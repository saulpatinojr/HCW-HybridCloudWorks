- **Labs: a lab is declared once, in the catalogue, and a visitor start is refused when the lab host is full.** A lab's id
  used to be typed by hand in nine places. Six of them are now written from the catalogue by one command,
  `node scripts/generate-lab-list.mjs`: the workspace template's lab map, option list and id pattern, the launcher's workspace
  map, the server's visitor workspace map, and a plain list the catalogue's test holds the rows to. A test fails, naming that
  command, when one of them is out of date. A new lab is typed into three places: its catalogue row, and under `lab-image/`
  its setup script and one line of the image smoke test (left alone here, because a change there publishes an image). What
  each list holds is unchanged, in the same order; five visitor workspace names that had drifted from the catalogue's are kept
  as they were. The template's unused `readme` text is removed. On the server, a visitor's start is now refused with a plain
  sentence when every workspace the lab host holds (5) is up, coming up or queued, whoever they belong to (counted with the
  read-only status token, and refused too when that count cannot be trusted), and the visitor limit can
  no longer be set above that number. A new test holds the host setting, the app setting and the server default to one
  number. Not enforced yet, and written up for the owner: the same limit for a signed-in learner, limits on processes and
  disk, and deleting stopped workspaces. Server code is live after the next server deploy; the template and launcher after
  the owner's next lab host run ([Adding a lab](docs/architecture/labs-host.md#adding-a-lab)).
