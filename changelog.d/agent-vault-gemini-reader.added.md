- **Agent vault: Google Gemini can be let in to read the agents' notes, and never to write.** It has an optional
  key of its own on the lab host, no doorbell, and a pause on the Agent vault page. The guard in front of the notes
  now finds out which agent a sign-in belongs to from the notes server's page of signed-in apps, and a sign-in with no
  agent's name can only read. Until the key is set nothing changes (ADR 0032, item 8).
