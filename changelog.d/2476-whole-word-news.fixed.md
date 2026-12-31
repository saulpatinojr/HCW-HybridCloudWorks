- **News categories are read by whole words, and an AI's topic list is cleaned before it is stored** ([#2476](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2476),
  Part A, slice one, the last part of step 6). A news item was put under AI/ML because "maintain" and "available" have the letters "ai"
  in them, and under Containers because "weeks" has "eks". Now a word counts only when it stands alone, with the same matching the
  Second Brain's tags use. A news draft made before the deploy keeps the category it has. The topics an AI writes on an article (`keyTopics`) are now
  kept to text only, once each, within the limits your own save has, so a bad list can no longer make your next save of that article
  fail. Server code: it works after the next server deploy.
