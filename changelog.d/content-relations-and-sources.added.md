- **Content: a piece can point at the designs, labs, certifications, talks and other pieces it covers.** Until now a piece
  could name only the one record it was written from. A framework article could not say which design applies it or which lab
  practises it, so those links were typed into the body by hand and went stale (audit findings CON-03, CON-04 and FWK-05). A
  piece now keeps one list, **Related records**, edited on its review page with the same record picker the other forms use.
  Each entry is a link to the record and nothing more: the name and address shown are read from the record every time, so a
  renamed design or a lab that moved is right everywhere at once. Twenty at most, and a piece cannot name itself. Two new kinds
  of record can be picked: the **built-in designs** and the **labs** that are open. Both are kept as code in the website, so the
  server reads a short list of them that a script writes (`node scripts/write-built-in-records.mjs`, run in `frontend/`) and a
  test holds to the code. A lab that is not open yet cannot be picked. The public answer for a published piece carries a
  related record only when that record is itself public (a certification or a talk only once it is in the published list), and
  no public page shows the list yet. A save of the list is refused, and nothing written, when the piece changed after it was read. A talk's edit form gains
  **Live pieces**: the published pieces that name the talk. An agent key (an API key an outside agent uses) sees and may name
  only the records its switches open, and its save keeps the ones it was not shown. Until the next server deploy: the list
  saves, but names are shown only for records picked in that visit, the two new kinds say "Could not read the list", and
  **Live pieces** says it needs the server update.
