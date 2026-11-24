# The LSAT check, on the R side.
#
# Run it first, once R and the packages are installed: it checks that mirt and
# eRm reproduce the published Rasch estimates for the LSAT data (Bock &
# Lieberman, 1970) and agree with the TypeScript core
# (scripts/lib/rasch, held to the same values by raschLsat.test.ts).
# Real public data only; it reads and writes nothing of the study's.
#
#   Rscript analysis/rasch/00_lsat_check.R

suppressPackageStartupMessages({
  library(mirt)
  library(eRm)
})

failures <- character(0)
check <- function(label, got, want, tolerance) {
  diff <- max(abs(got - want))
  ok <- is.finite(diff) && diff <= tolerance
  cat(sprintf("%-58s max |diff| %.5f (tolerance %.4f)  %s\n", label, diff, tolerance, if (ok) "ok" else "FAIL"))
  if (!ok) failures <<- c(failures, label)
}

lsat <- expand.table(LSAT6)
stopifnot(nrow(lsat) == 1000, all(colSums(lsat) == c(924, 709, 553, 763, 870)))

# 1. mirt's MML against Rizopoulos (2006), JSS 17(5): the Rasch model with
#    a = 1 and ability N(0, 1). mirt integrates on its own fixed grid, not 21
#    Gauss-Hermite points, so the tolerance is wider than the TypeScript one.
published_b <- c(-2.8720, -1.0630, -0.2576, -1.3881, -2.2188)
sv <- mirt(lsat, 1, itemtype = "Rasch", pars = "values")
sv$value[sv$name == "COV_11"] <- 1
sv$est[sv$name == "COV_11"] <- FALSE
fit <- mirt(lsat, 1, itemtype = "Rasch", pars = sv, SE = TRUE, verbose = FALSE)
b_mirt <- -coef(fit, simplify = TRUE)$items[, "d"]
check("mirt MML difficulties vs Rizopoulos (2006)", b_mirt, published_b, 0.005)
check("mirt MML log-likelihood vs Rizopoulos (2006)", extract.mirt(fit, "logLik"), -2473.054, 0.05)

# 2. eRm's CML against the TypeScript CML (sum-zero difficulties = -betapar).
ts_cml_b  <- c(-1.2561, 0.4749, 1.2360, 0.1684, -0.6232)
ts_cml_se <- c(0.1044, 0.0699, 0.0688, 0.0726, 0.0859)
rm_fit <- RM(lsat, sum0 = TRUE)
check("eRm CML difficulties vs TypeScript CML", -rm_fit$betapar, ts_cml_b, 0.001)
check("eRm CML SEs vs TypeScript CML", rm_fit$se.beta, ts_cml_se, 0.001)

# 3. mirt's WLE at the published difficulties against the TypeScript WLE,
#    for every raw score 0-5 (under Rasch the WLE depends only on the score).
ts_wle    <- c(-4.3859, -2.9208, -1.9793, -1.1303, -0.2015, 1.2534)
ts_wle_se <- c(1.7291, 1.1214, 0.9927, 0.9907, 1.1167, 1.7232)
fixed_sv <- mirt(lsat, 1, itemtype = "Rasch", pars = "values")
fixed_sv$value[fixed_sv$name == "d"] <- -published_b
fixed_sv$value[fixed_sv$name == "COV_11"] <- 1
fixed_sv$est <- FALSE
fixed <- mirt(lsat, 1, itemtype = "Rasch", pars = fixed_sv, TOL = NaN, verbose = FALSE)
patterns <- t(sapply(0:5, function(r) c(rep(1, r), rep(0, 5 - r))))
colnames(patterns) <- colnames(lsat)
wle <- fscores(fixed, method = "WLE", response.pattern = patterns, full.scores.SE = TRUE)
check("mirt WLE vs TypeScript WLE, scores 0-5", wle[, "F1"], ts_wle, 0.001)
check("mirt WLE SE vs TypeScript, scores 0-5", wle[, "SE_F1"], ts_wle_se, 0.001)

cat("\nR", R.version$major, ".", R.version$minor, " mirt ", as.character(packageVersion("mirt")),
    " eRm ", as.character(packageVersion("eRm")), "\n", sep = "")
if (length(failures) > 0) {
  cat("\nFAILED:", paste(failures, collapse = "; "), "\n")
  quit(status = 1)
}
cat("\nThe LSAT check passed.\n")
