# Shared by 01_calibration_day.R and 02_final_analysis.R.

# How an unanswered item is scored. "wrong", as in the Short Quiz
# and as the TypeScript analysis scores it; "missing"
# leaves it out of the likelihood, and the cross-checks then no longer match.
UNANSWERED <- "wrong"

COLUMNS <- c("player_code", "kind", "sitting_id", "seed", "design_id",
             "item_id", "revision", "competency", "stage", "block", "position",
             "choice_order", "chosen", "answered", "correct", "time_ms",
             "routing_score", "routed_block", "routing_cuts")

read_responses <- function(path) {
  r <- read.csv(path, colClasses = "character", na.strings = "")
  missing <- setdiff(COLUMNS, names(r))
  if (length(missing) > 0) stop("missing columns: ", paste(missing, collapse = ", "))
  if (any(grepl("@", r$player_code))) stop("a player_code looks like an email: codes only")
  r$score <- as.integer(r$correct)
  if (UNANSWERED == "missing") r$score[r$answered == "0"] <- NA
  r
}

# Persons x items, NA where an item was not given. One sitting per person and kind.
wide <- function(r, kind, items) {
  r <- r[r$kind == kind, ]
  dup <- duplicated(r[, c("player_code", "item_id")])
  if (any(dup)) stop(kind, ": a player answered an item twice")
  players <- sort(unique(r$player_code))
  m <- matrix(NA_integer_, length(players), length(items), dimnames = list(players, items))
  m[cbind(match(r$player_code, players), match(r$item_id, items))] <- r$score
  m
}

kr20 <- function(m) {
  # Complete data only; population variances, so KR-20 equals coefficient alpha.
  stopifnot(!anyNA(m))
  k <- ncol(m)
  p <- colMeans(m)
  total <- rowSums(m)
  (k / (k - 1)) * (1 - sum(p * (1 - p)) / mean((total - mean(total))^2))
}

# Infit and outfit mean squares at given abilities and difficulties,
# the same formula as scripts/lib/rasch/itemFit.ts. NA answers are skipped.
item_fit <- function(m, theta, b) {
  p <- plogis(outer(theta, b, "-"))
  w <- p * (1 - p)
  r2 <- (m - p)^2
  r2[is.na(m)] <- NA
  w[is.na(m)] <- NA
  data.frame(infit = colSums(r2, na.rm = TRUE) / colSums(w, na.rm = TRUE),
             outfit = colMeans(r2 / w, na.rm = TRUE),
             n = colSums(!is.na(m)))
}

# A unidimensional Rasch mirt object at fixed difficulties, for WLE scoring.
fixed_rasch <- function(m, b) {
  sv <- mirt::mirt(m, 1, itemtype = "Rasch", pars = "values")
  sv$value[sv$name == "d"] <- -b[match(sv$item[sv$name == "d"], colnames(m))]
  sv$value[sv$name == "COV_11"] <- 1
  sv$est <- FALSE
  mirt::mirt(m, 1, itemtype = "Rasch", pars = sv, TOL = NaN, verbose = FALSE)
}

wle_scores <- function(m, b) {
  # An item nobody was given (a block nobody was routed to) cannot be a column.
  m <- m[, colSums(!is.na(m)) > 0, drop = FALSE]
  s <- mirt::fscores(fixed_rasch(m, b), method = "WLE", response.pattern = m, full.scores.SE = TRUE)
  data.frame(player_code = rownames(m), theta = s[, "F1"], se = s[, "SE_F1"])
}

write_session <- function(dir) {
  writeLines(capture.output(sessionInfo()), file.path(dir, "sessionInfo.txt"))
}
