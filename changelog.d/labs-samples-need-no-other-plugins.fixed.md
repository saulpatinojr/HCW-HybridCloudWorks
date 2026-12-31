- **Labs: the lab runner can check the sample of every lab.** The runner works with no network and holds only
  the Azure Terraform plug-ins. The samples of four labs that are held back (AWS, Google Cloud, VMware and
  Docker) asked for other ones, so their check stopped before it began. Each sample is now plain Terraform that
  needs no plug-in, and a test fails when a lab's sample asks for one the lab image does not hold. The four labs
  stay held back until their steps are rebuilt.
