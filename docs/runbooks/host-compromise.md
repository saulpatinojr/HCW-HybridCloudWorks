# Incident playbook: lab host compromise

**What this is for:** the Hostinger lab host (`hcw-lab` / `lab.hybridcloudworks.com`) exhibits signs of unauthorized root access, container escape, backdoor installation, abnormal egress, or host firewall tampering.

**Doctrine:** **Assume compromise.** Do not attempt in-place remediation on an untrusted system. Isolate the machine immediately, revoke all identities and certificates granted to it, and rebuild from clean repository state.

---

## 1. Immediate isolation (Containment)

Act within 5 minutes to prevent lateral movement to connected services or Azure Arc.

### A. Network isolation
In Hostinger hPanel:
1. Open **VPS Management** -> `hcw-lab`.
2. Under **Firewall**, activate emergency restriction: block all incoming traffic, or stop the VPS instance.

If SSH is still accessible:
```bash
# Emergency iptables lockdown (allow only current SSH IP if needed, otherwise drop all)
sudo iptables -P INPUT DROP
sudo iptables -P FORWARD DROP
```

### B. Terminate workloads and runtime
```bash
# Force stop all containers
sudo docker stop $(sudo docker ps -q)
# Stop the labs agent and Docker (Coder runs as Docker Compose containers, so this stops it too)
sudo systemctl stop hcw-labs-agent docker
```

---

## 2. Invalidate host credentials and identities

Ensure credentials formerly resident on the host cannot authenticate against the estate:

### A. Disconnect Azure Arc
Remove the Arc machine registration so the compromised host cannot use its managed identity (the name is the default in `scripts/lab/Register-LabArc.ps1`). PowerShell:

```powershell
az connectedmachine delete --resource-group rg-lab-hybrid-prod-cus --name arcs-lab-hybrid-prod-cus-01 --yes
```

### B. Rotate Coder GitHub OAuth secret
1. Open the OAuth app under the organisation's [OAuth apps settings](https://github.com/organizations/HybridCloudWorks/settings/applications).
2. Click **Generate a new client secret**, and delete the old one.
3. The new secret goes into the rebuilt host's vault in step 3 below (`lab-host/README.md`, "Rotating the GitHub OAuth secret").

### C. Revoke the labs agent certificate
The agent signs in to the site with the certificate in `/etc/hcw/labs-agent.pem`, which `scripts/lab/Register-LabAgent.ps1` added to the app registration `sp-labs-agent-lab-hybrid-prod-cus-01`. Removing it from that registration is what stops it working:
1. Note the certificate's SHA-1 thumbprint (Entra lists certificates by it), if the host still answers:
   ```bash
   sudo openssl x509 -in /etc/hcw/labs-agent.crt -noout -fingerprint -sha1
   ```
2. In the Entra admin center, open **App registrations**, then `sp-labs-agent-lab-hybrid-prod-cus-01`, **Certificates & secrets**, and delete that certificate (or every certificate, if the host no longer answers). The rebuilt host makes a new key, and `Register-LabAgent.ps1` registers it.

### D. Seal and re-initialize HashiCorp Vault
If Vault on the lab host was unsealed:
```bash
vault operator seal
```
Assume Vault data and unseal keys are compromised. The clean rebuild will re-initialize Vault with fresh keys.

---

## 3. Clean rebuild from scratch

Follow [Labs host](labs-host.md) instructions for a verified installation:

Follow [Labs host](labs-host.md), section "Reinstalling the host", step by step. In short:

1. **Reinstall a clean OS image.** In Hostinger hPanel, reinstall plain **Ubuntu 26.04** (not a template that adds Docker or a panel), and give root the SSH key that `scripts/lab/Connect-Lab.ps1` printed. Reinstalling wipes the disk, including the Ansible vault, Vault's data and the Coder automation's rotation credential.
2. **Run `lab-host/bootstrap.sh` as root over SSH** from a trusted computer with a fresh checkout of `main`, as that section describes. Put the rotated secrets (step 2B above among them) into the new vault before the run that needs them.
3. **Re-onboard to Azure Arc** with `scripts/lab/Register-LabArc.ps1` ([Labs host](labs-host.md), "Re-onboarding a rebuilt host").
4. **Register the new agent certificate** with `scripts/lab/Register-LabAgent.ps1` (`lab-host/README.md`, "The agent identity").

---

## 4. Post-rebuild verification

1. **Verify user privilege separation (LAB-5):**
   Ensure Coder workspaces and user containers run unprivileged without Docker socket exposure:
   ```bash
   docker ps --format "table {{.Names}}\t{{.Image}}\t{{.Status}}"
   ```
2. **Check the hardening ran:** the `PLAY RECAP` at the end of the bootstrap run shows `failed=0`; the `hardening` and `host_firewall` roles are part of every run, so a clean recap is the check (there is no separate audit script).
3. **Verify audit logging:**
   Check that `auth` and `authpriv` syslog lines from the host are arriving at the Log Analytics workspace `log-plat-prod-cus-01` in `rg-mgmt-plat-prod-cus` (the data collection rule in `infra/lab-hybrid.tf` sends them once the host is Connected to Arc).
