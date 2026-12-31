- **Pressing Move or Remove always keeps the keyboard's place.** On the Home page card and the Related records field, the page
  moves the keyboard to the next button after a press. That step could run before the list was redrawn and lose the place. It
  now runs in the same step as the redraw. The fault also failed a test at random, which turned `main` red once.
