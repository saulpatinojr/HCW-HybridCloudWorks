- **The check that next-steps lists carry links now lives in the repository.** A small program runs when a Claude
  session is about to end its reply, and sends the reply back once when an item in a next-steps or waiting-on-you list
  has no link. It was a file on one computer, and was lost with its folder (`scripts/check-links-hook.mjs`).
