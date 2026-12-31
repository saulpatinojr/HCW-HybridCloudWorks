# Cert tracker: vouchers, exams and what a pass does

**Scope:** how to use the
[Cert tracker](https://hybridcloudworks.com/admin/cert-tracker): enter a
certification and its vouchers, check a vendor's portal, note a study
session, and record how the exam went. Only the owner can open this page. Why
it works this way is in the
[design note](../architecture/cert-tracker.md).

Every name below is made up.

## What goes here, and what does not

| What | Where it goes |
|---|---|
| A certification you are working on, its vouchers and its dates | The Cert tracker |
| **A voucher code** | **Nowhere on this site.** It stays in the email or in the vendor's portal |
| Study notes longer than one line | The [Second Brain](https://hybridcloudworks.com/admin/second-brain) |
| A certification you have earned | [Certifications](https://hybridcloudworks.com/admin/certifications) |
| The long list of certifications you might take one day | Your Notion list |

## Add a certification

1. Press **New record**.
2. Fill in **Name**, **Vendor** and **Exam code**, such as *Example Cloud
   Associate*, *Example Vendor*, *EX-100*. Use the same vendor and exam code
   as on Certifications, because a pass finds the entry there by those two.
3. Choose the **Status**. **Scheduled** needs an **Exam day**.
4. If you like, add the **Notion link** and the **Ambassador program id**.
   After a pass, the page offers a link to each.
5. Press **Save**. You should see the record in the **Queue** tab, nearest
   date first.

## Say when and where the exam is

1. Open the record, press **Edit** and fill in **Exam day**.
2. Under **The exam's hours and place**, fill in **Starts** and **Ends** as the
   test center gives them, and choose the test center's **Time zone**. For an
   online exam, use the zone your booking shows.
3. In **Where**, write *Online* or the test center's name and address.
4. Tick the Outlook box if the exam should also be on your own Outlook
   calendar. If you invite your work address to exams, it is invited too.
5. Press **Save**. Your Calendar then holds those hours. With no start, it
   holds the whole day.

Telegram says the exam a week before and again on the day, with its hours and
place. When the exam starts before 8 or 9 in the morning Central, the second
message comes the day before.

## Move the older exams and vouchers here

Before this page, exam dates and vouchers were saved on Certifications, on a
tab called **Dates**. Nothing can be added or changed there any more. The
booked exams and the vouchers that are not here yet are listed above the
[Queue](https://hybridcloudworks.com/admin/cert-tracker), under **Still on the
old list**. The vouchers appear there after the server deploy that brings
them; until then they show on
[Certifications, Renewals](https://hybridcloudworks.com/admin/certifications?tab=renewals),
under **Not in the Cert tracker yet**, and nothing is hidden.

1. If a line says **Not copied, because it looks like a voucher code**, press
   **Look at it on Renewals** first and put that text somewhere safe, such as
   the mail folder it came from. A voucher's code is never saved here, so that
   text is left behind.
2. Look at **Move it to**. The likely record is chosen already. Choose another,
   or **A new record**. Move an exam before the voucher that pays for it: the
   exam's record is then chosen for the voucher.
3. Press **Move it here**. Everything it has comes over, and the record opens.
   What you had typed here already stays. If you see a red line instead, read
   it: nothing was changed.
4. Check it on your [Calendar](https://hybridcloudworks.com/admin/calendar). It
   is there once, on the same day as before.

When the last one has moved, the box is gone.

- **A used voucher, or one that ran out,** comes over too, with that status.
- **A voucher with no last day** gets a day to check its portal, two weeks on.
- **What a voucher pays for and its notes** go into the record's notes.
- **A voucher you had typed here as well,** with the same name, last day and
  status, is joined to the old one and not added a second time. When that is
  not certain it is added, so you may see it twice: take one off.
- **Two old vouchers with the same name and last day** both come over.
- **Move from one browser tab at a time.** Two tabs that move the same one into
  two different records at the same moment can both succeed. Take one off then.
- **An exam already over** (passed, not passed or canceled) is not moved. It
  stays on Renewals, to read.
- **The old copy is not deleted.** It stays stored and in the backup. If you
  delete the record here, the old exam or voucher is listed again.
- **Outlook:** a voucher's last day was on your Outlook calendar while it was on
  the old list. Once moved it is on the Calendar here and Telegram reminds you,
  and Outlook no longer has it. A moved exam stays on Outlook.

## Add a voucher

1. Open the record and press **Edit**, then **Add voucher**.
2. In **Label**, write what it is, such as *Example voucher from the
   workshop*. **Do not type the code.**
3. In **Where it is**, choose where the code already is:
    - **A mailbox:** write which mailbox and which folder.
    - **A vendor's portal:** write the portal's name and the address of its
      sign-in page.
    - **Somewhere else:** write a short hint.
4. Fill in the days you know. **Book by** is the last day to book the exam.
   **Expires** is the voucher's last day. A voucher can be lost on its book-by
   day, weeks before it expires.
5. If you know neither day, set **Check the portal on**.
6. Press **Save**.

The page refuses text that looks like a code. If it refuses something that is
not one, write it in other words.

## Check a vendor's portal

Some vouchers show only in the vendor's portal, with no last day. The
**Portal checks** tab lists those, so that they are not forgotten.

1. Open **Portal checks** and press **Open the portal** on the row.
2. Sign in there and see if the voucher is still good.
3. Back on the row, choose the next day to check, or leave the box empty to
   check again in 14 days.
4. Press **Checked today**.

If the portal now shows a last day, put it on the voucher. If the voucher is
gone, set its **Status** to **Expired**.

## Note a study session

A **spark** is one line about a study session: what clicked, or what to look at
again.

1. Open the record and find **Study sparks**.
2. Write the line, add the minutes if you like, and press **Add spark**.

**Anything longer goes to the Second Brain.** Press **Write it up** beside the
spark. A new note opens there with its title, tags, first line and a link back
already filled in. Nothing is kept until you save the note. After you save it,
the spark shows **Open its note**. An agent key that you allow to read the
Second Brain can read a note you save there. No key can read the tracker.

After an exam, never write down its questions or answers, here or anywhere
else. The rules you agreed to at the exam forbid it.

## When you pass

1. Open the record. Its status must be **Scheduled**.
2. Press **Mark as passed**.
3. Check the **Exam day** and the **Voucher used**.
4. Fill in **Expires** and **Renewal due** if the certification has them.
5. Untick anything you do not want, then press **Mark as passed**.

This is what it does:

- It keeps the attempt and marks the voucher used.
- It adds the certification to Certifications, or updates the entry with the
  same vendor and exam code.
- If there is a renewal day after the exam, it starts a separate record for
  the renewal. When you pass a renewal, fill in the new **Renewal due** day, or
  no new record is started.
- It moves this record to the **Passed** tab. That cannot be undone from the
  page.

**It never puts anything on your public site.** A new entry on Certifications
starts hidden. To show it, open it there, tick **Display**, save, and press
**Update Cert Catalog**. An entry the site already shows stays shown; its new
dates appear after the next **Update Cert Catalog**.

The last screen lists what is left for you: open the entry on Certifications,
move the row in Notion, record it on Ambassador, or start a **How I passed**
draft. The draft is an outline. It opens in Drafts and nothing is published
until you publish it.

**If the page asks which entry on Certifications is meant,** two or more have
that vendor and exam code. Choose one and press **Mark as passed** again.

**If it stops part-way,** press **Mark as passed** again. It carries on from
where it stopped and adds nothing twice.

## When you fail

1. Open the record and press **Record a fail**.
2. Check the **Exam day** and the **Voucher used**.
3. If you know it, fill in **Retake allowed from**.
4. Press **Record a fail**. The attempt stays on the record for good.

For the retake, press **Edit**, add the new voucher and exam day, and set the
status back to **Scheduled**.

## Where the dates show up

- **Dashboard:** a box with the nearest dates. The "waiting for you" list also
  names a voucher about to be lost unused, and a portal check that is due.
- **Calendar and Telegram:** exam days and voucher days
  ([when, and what it says](../architecture/cert-tracker.md#deadlines-on-the-dashboard-the-calendar-and-telegram)).
- **Your own calendar:** press **Download calendar file** on the Queue tab and
  open the file.

## If something is wrong

| What you see | What to do |
|---|---|
| "The Cert tracker has no storage yet" | The database part is missing. Follow the order at the top of the [design note](../architecture/cert-tracker.md) |
| "The server for this Page is not deployed yet", or a button says it works after the next server deploy | Run [Deploy Functions](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml) and approve it, then press **Refresh** |
| An exam's hours are missing from the form, and a line says they work after the next server deploy | Run [Deploy Functions](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml) and approve it, then press **Refresh** |
| The record changed since you opened it | Press **Reload the record** in the dialog, or **Reload latest** at the top of the page, and try again. Another tab or device saved it first |

## Where the parts live

| Part | Where |
|---|---|
| The page | `frontend/src/pages/admin/CertTrackerPage.jsx` and `certTracker/` beside it |
| The server | `functions/src/lib/cert-tracker/` |
| The database container | `cert_tracker`, in the nightly backup |
