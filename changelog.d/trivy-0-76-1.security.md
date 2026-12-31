- **The security scanner Trivy moves from 0.69.3 to 0.76.1.** Two jobs download it: the Terraform check on every pull
  request and the weekly scan of the lab images. The old version had two flaws that let a file it downloads be written
  outside its own folder (GHSA-mcj4-mphf-j9ff and GHSA-8rc5-4fr6-64pw). The new one is the version the lab add-ons
  already use. Nothing about what the scans refuse has changed.
