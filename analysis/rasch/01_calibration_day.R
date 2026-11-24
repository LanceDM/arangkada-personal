# OPTIONAL cross-check of calibration day. Nothing in
# the thesis depends on it.
#
# The frozen scale is the TypeScript CML's (scripts/raschCalibrate.ts, which
# writes analysis/rasch/frozen-calibration.json and .csv). This script fits the
# same pre-tests with eRm and confirms the two agree within 0.001 logits. It
# also writes eRm's fit statistics and item-restscore, descriptive.
#
#   npx tsx scripts/raschCalibrate.ts analysis/rasch/data/responses.csv
#   Rscript analysis/rasch/01_calibration_day.R [responses.csv] [output dir]

suppressPackageStartupMessages({
  library(eRm)
  library(iarm)
})
args <- commandArgs(trailingOnly = TRUE)
here <- "analysis/rasch"
source(file.path(here, "common.R"))
input <- if (length(args) >= 1) args[1] else file.path(here, "data", "responses.csv")
out <- if (length(args) >= 2) args[2] else file.path(here, "output")
dir.create(out, showWarnings = FALSE, recursive = TRUE)

r <- read_responses(input)
items <- sort(unique(r$item_id[r$kind == "pre"]))
competency <- tapply(r$competency, r$item_id, function(x) x[1])[items]
pre <- wide(r, "pre", items)
if (anyNA(pre)) stop("the pre-test is incomplete: every participant answers every item")
cat(sprintf("%d pre-tests, %d items\n", nrow(pre), ncol(pre)))

# Items everyone got right or wrong, and persons at a zero or perfect score,
# carry no information for CML: take them out until none is left
# (scripts/lib/rasch/cml.ts does the same).
keep_items <- items
keep_persons <- rownames(pre)
repeat {
  m <- pre[keep_persons, keep_items, drop = FALSE]
  s <- rowSums(m)
  persons <- keep_persons[s > 0 & s < length(keep_items)]
  m <- pre[persons, keep_items, drop = FALSE]
  p <- colMeans(m)
  its <- keep_items[p > 0 & p < 1]
  if (identical(persons, keep_persons) && identical(its, keep_items)) break
  keep_persons <- persons
  keep_items <- its
}
p_all <- colMeans(pre)
status <- ifelse(items %in% keep_items, "estimated",
                 ifelse(colMeans(pre[keep_persons, , drop = FALSE]) == 1, "all-correct", "all-wrong"))

fit <- RM(pre[keep_persons, keep_items], sum0 = TRUE)
b <- setNames(rep(NA_real_, length(items)), items)
se <- b
b[keep_items] <- -fit$betapar
se[keep_items] <- fit$se.beta

# Fit, descriptive: infit and outfit from eRm's person estimates,
# and item-restscore (a conditional test, no simulation). Nothing is dropped.
pp <- person.parameter(fit)
ifit <- itemfit(pp)
restscore <- tryCatch(item_restscore(fit), error = function(e) NULL)

result <- data.frame(
  item_id = items, competency = competency, status = status,
  difficulty = b, se = se, pct_correct = 100 * p_all,
  infit = NA_real_, outfit = NA_real_, row.names = NULL)
result$infit[match(keep_items, items)] <- ifit$i.infitMSQ
result$outfit[match(keep_items, items)] <- ifit$i.outfitMSQ
write.csv(result, file.path(out, "erm_calibration.csv"), row.names = FALSE)
if (!is.null(restscore)) capture.output(print(restscore), file = file.path(out, "calibration_item_restscore.txt"))

cat(sprintf("KR-20 of the pre-test (all %d items): %.3f\n", ncol(pre), kr20(pre)))
cat(sprintf("%d estimated, %d all-correct, %d all-wrong; %d extreme scores left out\n",
            sum(status == "estimated"), sum(status == "all-correct"), sum(status == "all-wrong"),
            nrow(pre) - length(keep_persons)))

# The cross-check: eRm and the frozen TypeScript CML must agree.
ts_path <- file.path(here, "frozen-calibration.csv")
if (!file.exists(ts_path)) stop("run scripts/raschCalibrate.ts first: ", ts_path, " is missing")
ts <- read.csv(ts_path, colClasses = c("character", "character", "character", "numeric", "numeric"))
if (!setequal(ts$item_id[ts$status == "estimated"], keep_items)) stop("eRm and TypeScript estimated different items")
diff_b <- max(abs(ts$difficulty[match(keep_items, ts$item_id)] - b[keep_items]))
diff_se <- max(abs(ts$se[match(keep_items, ts$item_id)] - se[keep_items]))
cat(sprintf("eRm vs TypeScript CML: max |diff| difficulty %.6f, SE %.6f\n", diff_b, diff_se))
if (diff_b > 0.001 || diff_se > 0.001) stop("eRm and the TypeScript CML disagree: report it before the scale is used")

write_session(out)
cat("eRm agrees with the frozen TypeScript scale.\n")
