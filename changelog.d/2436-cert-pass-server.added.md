- **Cert tracker: the server can record how an exam went** ([#2436](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2436),
  steps T4a to T4c, server half). **Mark as passed** adds the attempt, marks the voucher used, and creates the certification on
  Certifications with Display off, or updates the one that is there. When that one has a renewal day still to come, it starts a
  separate renewal record. A pass never shows a certification on the public site, and a second press finds the first result.
  **Record a fail** keeps the attempt and the first day a retake is allowed. The Dashboard's "waiting for you" list now shows the
  owner a voucher about to be lost unused and a portal check that is due. A draft can be started in the Pipeline from a record;
  no agent key can send or see that link. The buttons come with the next website change. Server code: live only after the next
  server deploy.
