// What was written, refused and switched: one line each in the container's log,
// and the last ones for the site. Never a note's text, and never a key.
import { appendFile } from "node:fs/promises"

const KEPT = 50

export const activity = (file) => {
  const recent = []
  return {
    latestFirst: () => recent.toReversed(),
    add: (entry) => {
      const stamped = { at: new Date().toISOString(), ...entry }
      recent.push(stamped)
      if (recent.length > KEPT) recent.shift()
      const line = JSON.stringify(stamped)
      console.log(line)
      if (file) appendFile(file, line + "\n").catch((e) => console.error("audit write failed:", e.code))
    },
  }
}
