# OPTIONAL, after the last post-test. Nothing in the
# thesis depends on it: the study's numbers are scripts/raschScore.ts's,
# anchored at the frozen calibration-day difficulties.
#
# Part 1, the cross-check: mirt's WLE at the frozen difficulties must match
# the TypeScript scores (output/persons.csv) within 0.001.
#
# Part 2, a sensitivity analysis: re-estimates every item from all the data
# by MML in a longitudinal two-dimensional Rasch model. Each item has one
# difficulty at both sittings, "pre" and "post" are two correlated
# abilities, and the pre mean is fixed at 0, so the post mean is the group's
# gain. It answers Wang et al. (2025)'s point that anchoring ignores that the
# same people sat twice. At about 20 players it is underpowered, so it is
# reported beside the anchored result, never in its place. If it does not
# converge, it falls back to a two-group model with equal difficulties.
#
#   npx tsx scripts/raschScore.ts analysis/rasch/data/responses.csv
#   Rscript analysis/rasch/02_final_analysis.R [responses.csv] [output dir] [--no-drift]
#
# Exploratory: there is no comparison group.

suppressPackageStartupMessages(library(mirt))
args <- commandArgs(trailingOnly = TRUE)
drift <- !("--no-drift" %in% args)
args <- setdiff(args, "--no-drift")
here <- "analysis/rasch"
source(file.path(here, "common.R"))
input <- if (length(args) >= 1) args[1] else file.path(here, "data", "responses.csv")
out <- if (length(args) >= 2) args[2] else file.path(here, "output")
dir.create(out, showWarnings = FALSE, recursive = TRUE)

r <- read_responses(input)
items <- sort(unique(r$item_id[r$kind == "pre"]))
k <- length(items)
pre <- wide(r, "pre", items)
post <- wide(r, "post", items)
players <- intersect(rownames(pre), rownames(post))
cat(sprintf("%d pre-tests, %d post-tests, %d with both; %d items\n",
            nrow(pre), nrow(post), length(players), k))
pre <- pre[players, ]
post <- post[players, ]
n <- length(players)

# --- Part 1: the cross-check of the TypeScript anchored scores ----------------
frozen <- read.csv(file.path(here, "frozen-calibration.csv"),
                   colClasses = c("character", "character", "character", "numeric", "numeric"))
scale <- frozen$item_id[frozen$status == "estimated"]
b_frozen <- setNames(frozen$difficulty[frozen$status == "estimated"], scale)
ts_persons <- read.csv(file.path(out, "persons.csv"), colClasses = c(player_code = "character"))
anchored_pre <- wle_scores(pre[, scale, drop = FALSE], b_frozen)
anchored_post <- wle_scores(post[, scale, drop = FALSE], b_frozen)
idx <- match(players, ts_persons$player_code)
diff_anchored <- max(abs(c(anchored_pre$theta - ts_persons$theta_pre[idx], anchored_post$theta - ts_persons$theta_post[idx],
                           anchored_pre$se - ts_persons$se_pre[idx], anchored_post$se - ts_persons$se_post[idx])))
cat(sprintf("mirt WLE at the frozen difficulties vs TypeScript: max |diff| %.6f\n", diff_anchored))
if (!is.finite(diff_anchored) || diff_anchored > 0.001) stop("mirt and the TypeScript anchored scores disagree")

# --- Part 2: the MML sensitivity analysis -------------------------------------
# --- The joint model ---------------------------------------------------------
# A block nobody was routed to leaves its items with no post-test answers;
# those columns are left out of the post side.
post_items <- items[colSums(!is.na(post)) > 0]
kp <- length(post_items)
pair <- match(post_items, items)
both <- cbind(pre, post[, post_items, drop = FALSE])
colnames(both) <- c(paste0("pre_", items), paste0("post_", post_items))
# Each post column's difficulty is constrained equal to its pre column's,
# except the items in `free` (the drift check frees one at a time).
model_text <- function(free = character(0)) {
  keep <- which(!(post_items %in% free))
  sprintf("PRE = 1-%d\nPOST = %d-%d\nCOV = PRE*POST\nMEAN = POST\nCONSTRAIN = %s",
          k, k + 1, k + kp, paste(sprintf("(%d, %d, d)", pair[keep], k + keep), collapse = ", "))
}
joint <- mirt(both, mirt.model(model_text()), itemtype = "Rasch", SE = TRUE, verbose = FALSE)
used <- "longitudinal two-dimensional Rasch"
if (!extract.mirt(joint, "converged")) {
  used <- "two-group Rasch (fallback: the joint model did not converge)"
  stacked <- rbind(pre, post)
  group <- factor(rep(c("pre", "post"), each = n), levels = c("pre", "post"))
  joint <- multipleGroup(stacked, 1, group = group, itemtype = "Rasch", SE = TRUE, verbose = FALSE,
                         invariance = c(items, "free_means", "free_var"))
}
cat("Model:", used, "\n")

pars <- coef(joint, printSE = TRUE)
if (used == "longitudinal two-dimensional Rasch") {
  d <- t(sapply(paste0("pre_", items), function(i) pars[[i]][, "d"]))
  gp <- pars$GroupPars
  gain_latent <- c(estimate = gp["par", "MEAN_2"], se = gp["SE", "MEAN_2"])
} else {
  d <- t(sapply(items, function(i) pars$pre[[i]][, "d"]))
  gp <- pars$post$GroupPars
  gain_latent <- c(estimate = gp["par", "MEAN_1"], se = gp["SE", "MEAN_1"])
}
b <- setNames(-d[, "par"], items)
b_se <- setNames(d[, "SE"], items)

# --- Abilities: WLE at the final difficulties --------------------------------
wle_pre <- wle_scores(pre, b)
wle_post <- wle_scores(post, b)
persons <- data.frame(
  player_code = players,
  theta_pre = wle_pre$theta, se_pre = wle_pre$se,
  theta_post = wle_post$theta, se_post = wle_post$se)
persons$gain <- persons$theta_post - persons$theta_pre
persons$gain_se <- sqrt(persons$se_pre^2 + persons$se_post^2)
persons$gain_beyond_error <- abs(persons$gain) > 1.96 * persons$gain_se

# --- Items -------------------------------------------------------------------
stacked_m <- rbind(pre, post)
fit <- item_fit(stacked_m, c(persons$theta_pre, persons$theta_post), b)
item_table <- data.frame(
  item_id = items,
  competency = tapply(r$competency, r$item_id, function(x) x[1])[items],
  difficulty = b, se = b_se,
  pct_correct_pre = 100 * colMeans(pre, na.rm = TRUE),
  pct_correct_post = 100 * colMeans(post, na.rm = TRUE),
  n_post = colSums(!is.na(post)),
  infit = fit$infit, outfit = fit$outfit, row.names = NULL)

reliability <- function(theta, se) 1 - mean(se^2) / var(theta)
kr20_pre <- if (anyNA(pre)) NA else kr20(pre)

# --- The group: exploratory, no comparison group -----------------------------
tt <- t.test(persons$theta_post, persons$theta_pre, paired = TRUE)
dz <- mean(persons$gain) / sd(persons$gain)
# 95% CI for d_z from the noncentral t distribution.
t_obs <- unname(tt$statistic)
ncp_at <- function(p) uniroot(function(ncp) pt(t_obs, n - 1, ncp) - p, c(-50, 50))$root
dz_ci <- c(ncp_at(0.975), ncp_at(0.025)) / sqrt(n)

# --- Routing: was each person routed where the final estimates would send them? ----
post_rows <- r[r$kind == "post" & r$player_code %in% players, ]
routed <- tapply(post_rows$routed_block, post_rows$player_code, function(x) x[1])[players]
block_items <- lapply(c(easy = "easy", medium = "medium", hard = "hard"), function(bl)
  unique(post_rows$item_id[post_rows$block == bl]))
info_at <- function(theta, ids) sum(plogis(theta - b[ids]) * (1 - plogis(theta - b[ids])))
best <- sapply(persons$theta_post, function(t)
  names(which.max(sapply(block_items, function(ids) if (length(ids)) info_at(t, ids) else -Inf))))
routing <- data.frame(player_code = players, routing_score = tapply(as.integer(post_rows$routing_score),
  post_rows$player_code, function(x) x[1])[players], routed = routed, most_informative_at_final_theta = best)

# --- Unidimensionality: Q3 on the pre-test, descriptive ----------------------
q3 <- tryCatch(residuals(fixed_rasch(pre, b), type = "Q3", verbose = FALSE), error = function(e) NULL)

# --- Drift, pre to post: one item's post difficulty freed at a time ----------
drift_table <- NULL
if (drift && used == "longitudinal two-dimensional Rasch") {
  # Drift is relative to the other items: if every item got easier, that is
  # the gain. With ~7 post-test answers per second-stage item this is
  # descriptive only (Jurich & Liu, 2023; verify).
  drift_table <- do.call(rbind, lapply(post_items, function(item) {
    free <- mirt(both, mirt.model(model_text(item)), itemtype = "Rasch", SE = TRUE, verbose = FALSE)
    cf <- coef(free, printSE = TRUE)
    b_pre <- -cf[[paste0("pre_", item)]][, "d"]
    b_post <- -cf[[paste0("post_", item)]][, "d"]
    lr <- anova(joint, free, verbose = FALSE)
    data.frame(item_id = item, b_pre = b_pre["par"], b_post = b_post["par"],
               change = b_post["par"] - b_pre["par"],
               change_se = sqrt(b_pre["SE"]^2 + b_post["SE"]^2),
               lr_chisq = lr$X2[2], p = lr$p[2], n_post = sum(!is.na(post[, item])), row.names = NULL)
  }))
}

# --- Write -------------------------------------------------------------------
write.csv(item_table, file.path(out, "mml_items.csv"), row.names = FALSE)
write.csv(persons, file.path(out, "mml_persons.csv"), row.names = FALSE)
write.csv(routing, file.path(out, "mml_routing.csv"), row.names = FALSE)
if (!is.null(drift_table)) write.csv(drift_table, file.path(out, "mml_drift.csv"), row.names = FALSE)
summary_lines <- c(
  sprintf("SENSITIVITY ANALYSIS (not the study's result). Model: %s", used),
  sprintf("Participants with both sittings: %d; items: %d", n, k),
  sprintf("Latent mean gain (post mean, pre fixed at 0): %.3f logits, SE %.3f", gain_latent["estimate"], gain_latent["se"]),
  sprintf("Mean WLE gain: %.3f logits; paired t(%d) = %.3f, p = %.4f", mean(persons$gain), n - 1, t_obs, tt$p.value),
  sprintf("d_z = %.3f, 95%% CI [%.3f, %.3f]", dz, dz_ci[1], dz_ci[2]),
  sprintf("Gains beyond 1.96 SE: %d of %d", sum(persons$gain_beyond_error), n),
  sprintf("KR-20, pre-test: %s", if (is.na(kr20_pre)) "n/a (unanswered treated as missing)" else sprintf("%.3f", kr20_pre)),
  sprintf("WLE person reliability: pre %.3f, post %.3f",
          reliability(persons$theta_pre, persons$se_pre), reliability(persons$theta_post, persons$se_post)),
  sprintf("Routed to a block other than the most informative at the final post-test WLE: %d of %d",
          sum(routing$routed != routing$most_informative_at_final_theta), n),
  if (is.null(q3)) "Q3: not computed" else sprintf("Q3 (pre-test): max |Q3| off the diagonal %.3f",
    max(abs(q3[upper.tri(q3)]))),
  "Exploratory: one group, no comparison group. Gains show the course teaches; they are not evidence of the optimization.")
writeLines(summary_lines, file.path(out, "mml_summary.txt"))
writeLines(summary_lines)
write_session(out)
