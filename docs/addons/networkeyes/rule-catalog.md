# Rule catalog

Generated in the AddOn repository [saulpatinojr/HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn) by `scripts/rules-doc.py`; do not edit by hand. After an engine bump, refresh it from a checkout of the AddOn beside the website's: `uv run python scripts/rules-doc.py --out ../HCW-HybridCloudWorks/docs/addons/networkeyes/rule-catalog.md`.

Rules version `2026.11.1`, topology model `1.5.0`: 45 rules, 34 evaluated over an export, 11 registered as live-only (reported in `unknowns[]`, never dropped).

Provenance: the rules come from the engine wheel `network-assessment-azure-engine 0.1.5`, released by `saulpatinojr/HCW-NetworkEyes_App` and pinned in `pyproject.toml` (the `ENGINE_REF` line). Titles, facts and remediation are hedge-free (the observed-state enforcer gates them).

**[VERIFY]** every `Learn` link is the most plausible page on learn.microsoft.com as of 2026-10-10 and awaits the owner's confirmation. **[VERIFY] [REVIEW REQUIRED]** every framework control reference is a compliance claim carried over from the Core and awaits legal/compliance review before public exposure.

## Rules

| Id | v | Severity | Category | Applies to | Title | Evidence | Learn | Frameworks |
|---|---|---|---|---|---|---|---|---|
| AZ-BCDR-001 | 1 | medium | BC/DR | export | Azure Firewall is not zone-redundant | firewalls[].zones | [learn.microsoft.com](https://learn.microsoft.com/azure/firewall/deploy-availability-zone-powershell) [VERIFY] | Azure Well-Architected Framework: RE-5 — Design for redundancy; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-BCDR-002 | 1 | medium | BC/DR | export | VPN gateway runs in active-passive mode | virtual_network_gateways[].active_active (gateway_type Vpn) | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-highlyavailable) [VERIFY] | Azure Well-Architected Framework: RE-5 — Design for redundancy; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-BCDR-003 | 1 | high | BC/DR | export | Single ExpressRoute gateway terminates all circuit connectivity | express_route_circuits[], virtual_network_gateways[gateway_type=ExpressRoute] | [learn.microsoft.com](https://learn.microsoft.com/azure/expressroute/expressroute-about-virtual-network-gateways) [VERIFY] | Azure Well-Architected Framework: RE-5 — Design for redundancy; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-BCDR-004 | 1 | high | BC/DR | export | Azure Firewall is a single point of failure for the tenant footprint | firewalls[] and vnets[] across every unblocked subscription | [learn.microsoft.com](https://learn.microsoft.com/azure/architecture/networking/architecture/hub-spoke) [VERIFY] | Azure Well-Architected Framework: RE-5 — Design for redundancy; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-BCDR-005 | 1 | medium | BC/DR | export | Virtual network gateway is not zone-redundant | virtual_network_gateways[].zones (non-Basic SKUs) | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/about-zone-redundant-vnet-gateways) [VERIFY] | Azure Well-Architected Framework: RE-5 — Design for redundancy; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-BCDR-006 | 1 | medium | BC/DR | export | Application Gateway is not zone-redundant | application_gateways[].zones (v2 SKUs) | [learn.microsoft.com](https://learn.microsoft.com/azure/application-gateway/application-gateway-autoscaling-zone-redundant) [VERIFY] | Azure Well-Architected Framework: RE-5 — Design for redundancy; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-BCDR-007 | 1 | low | BC/DR | export | Standard load balancer is not zone-redundant | load_balancers[].zones (Standard SKU) | [learn.microsoft.com](https://learn.microsoft.com/azure/reliability/reliability-load-balancer) [VERIFY] | Azure Well-Architected Framework: RE-5 — Design for redundancy; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-COST-001 | 1 | low | FinOps | export | Orphaned public IP incurs charges with no workload | public_ips[].associated_resource_type | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/ip-services/public-ip-addresses) [VERIFY] | FinOps Framework: Workload optimization — rightsizing and waste elimination; Azure Well-Architected Framework: CO-7 — Optimize component costs [VERIFY] |
| AZ-COST-002 | 1 | medium | FinOps | live-only | Gateway billed but moved zero traffic in 24 hours | network_metrics.gateway_metrics[].ingress_bytes_24h / egress_bytes_24h | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/about-gateway-skus) [VERIFY] | FinOps Framework: Workload optimization — rightsizing and waste elimination; Azure Well-Architected Framework: CO-7 — Optimize component costs [VERIFY] |
| AZ-COST-003 | 1 | low | FinOps | live-only | VPN gateway SKU is oversized for observed traffic | network_metrics.gateway_metrics[].utilization_pct (gateway_type Vpn) | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/about-gateway-skus) [VERIFY] | FinOps Framework: Workload optimization — rightsizing and waste elimination; Azure Well-Architected Framework: CO-7 — Optimize component costs [VERIFY] |
| AZ-COST-004 | 1 | low | FinOps | export | NAT gateway has no associated subnets | nat_gateways[].associated_subnet_ids | [learn.microsoft.com](https://learn.microsoft.com/azure/nat-gateway/nat-overview) [VERIFY] | FinOps Framework: Workload optimization — rightsizing and waste elimination; Azure Well-Architected Framework: CO-7 — Optimize component costs [VERIFY] |
| AZ-COST-005 | 1 | medium | FinOps | live-only | Azure Firewall billed while processing zero traffic | network_metrics.firewall_metrics[] rule hit counters | [learn.microsoft.com](https://learn.microsoft.com/azure/firewall/overview) [VERIFY] | FinOps Framework: Workload optimization — rightsizing and waste elimination; Azure Well-Architected Framework: CO-7 — Optimize component costs [VERIFY] |
| AZ-NET-001 | 1 | low | Network Protection | export | VNet does not have DDoS Protection enabled | vnets[].ddos_protection_enabled | [learn.microsoft.com](https://learn.microsoft.com/azure/ddos-protection/ddos-protection-overview) [VERIFY] | Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; ISO 27001:2022: A.8.20 — Networks security; HIPAA §164.312: (e)(2)(ii) — Encryption and decryption (addressable); integrity controls for ePHI in transit; FedRAMP Moderate: SC-5 — Denial of Service Protection; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-002 | 2 | high | Network Segmentation | export | Subnet has no Network Security Group | vnets[].subnets[].nsg_id | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview) [VERIFY] | Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; CIS Microsoft Azure Foundations Benchmark: 6.2; PCI-DSS 4.0: Req 1.2 — Network security controls configured and maintained; ISO 27001:2022: A.8.22 — Segregation of networks; HIPAA §164.312: (a)(1) — Access control: unique user identification and network access controls for ePHI systems; FedRAMP Moderate: SC-7 — Boundary Protection; CISA ZTMM v2: 3.1 Network Segmentation [VERIFY] |
| AZ-NET-003 | 2 | critical | Network Security | export | Azure Firewall Threat Intelligence mode is not set to Deny | firewalls[].threat_intel_mode (or the linked firewall policy's) | [learn.microsoft.com](https://learn.microsoft.com/azure/firewall/threat-intel) [VERIFY] | Azure Well-Architected Framework: NS-4 — Protect applications from external network attacks; NIST CSF: PR.PT-4; PCI-DSS 4.0: Req 1.3 — Restrict inbound and outbound traffic; ISO 27001:2022: A.8.20 — Networks security; HIPAA §164.312: (e)(1) — Transmission security: guard against unauthorized access to ePHI in transit; FedRAMP Moderate: SC-7 — Boundary Protection; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-004 | 1 | low | Connectivity | export | Single ExpressRoute circuit — no redundancy | express_route_circuits[] | [learn.microsoft.com](https://learn.microsoft.com/azure/expressroute/designing-for-high-availability-with-expressroute) [VERIFY] | Azure Well-Architected Framework: RE-3 — Use redundant connectivity; ISO 27001:2022: A.8.21 — Security of network services; HIPAA §164.312: (a)(2)(ii) — Automatic logoff / contingency operations; availability of ePHI systems; FedRAMP Moderate: CP-8 — Telecommunications Services (redundancy); CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-005 | 1 | low | Routing & Transit | export | VNet peering allows gateway transit but VNet has no gateway | vnets[].peerings[].allow_gateway_transit, virtual_network_gateways[].subnet_id | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-peering-gateway-transit) [VERIFY] | Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; FedRAMP Moderate: SC-7 — Boundary Protection; CISA ZTMM v2: 3.1 Network Segmentation [VERIFY] |
| AZ-NET-006 | 2 | high | Monitoring & Visibility | export | VNet has no NSG flow logs enabled | vnets[].flow_logs_enabled (an export: networkwatchers/flowlogs rows projected onto the VNet) | [learn.microsoft.com](https://learn.microsoft.com/azure/network-watcher/vnet-flow-logs-overview) [VERIFY] | Azure Well-Architected Framework: NS-2 — Monitor network security; NIST CSF: DE.CM-1 — The network is monitored to detect potential cybersecurity events; HIPAA §164.312: (b) — Audit controls: hardware/software activity records for ePHI systems; FedRAMP Moderate: AU-2 — Audit Events; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-007 | 3 | high | Application Security | export | Application Gateway WAF is disabled | application_gateways[].waf_enabled (or the linked WAF policy's state, per gateway, listener and path rule) | [learn.microsoft.com](https://learn.microsoft.com/azure/web-application-firewall/ag/ag-overview) [VERIFY] | Azure Well-Architected Framework: NS-4 — Protect applications from external network attacks; PCI-DSS 4.0: Req 1.3 — Restrict inbound and outbound traffic; ISO 27001:2022: A.8.23 — Web filtering; HIPAA §164.312: (e)(1) — Transmission security: protect ePHI APIs from injection and web-layer attacks; FedRAMP Moderate: SC-7 — Boundary Protection; CISA ZTMM v2: 3.2 Traffic Management; CISA ZTMM v2: 4.0 Application and Workload Protection [VERIFY] |
| AZ-NET-008 | 1 | high | Performance | live-only | Virtual Network Gateway utilization exceeds 80% | network_metrics.gateway_metrics[].utilization_pct | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/monitor-vpn-gateway) [VERIFY] | Azure Well-Architected Framework: PE-3 — Monitor and optimize network performance; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-009 | 2 | high | Network Security | live-only | Azure Firewall with no rule hits or no processed data | network_metrics.firewall_metrics[] | [learn.microsoft.com](https://learn.microsoft.com/azure/firewall/firewall-diagnostics) [VERIFY] | Azure Well-Architected Framework: NS-4 — Protect applications from external network attacks; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-010 | 1 | high | Performance | live-only | Load Balancer SNAT port utilization exceeds 80% | network_metrics.lb_metrics[].snat_port_utilization_pct | [learn.microsoft.com](https://learn.microsoft.com/azure/load-balancer/load-balancer-outbound-connections) [VERIFY] | Azure Well-Architected Framework: RE-4 — Design for scale out; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-011 | 2 | high | Network Segmentation | export | Subnet address space is close to exhaustion | vnets[].subnets[].ip_configuration_count against the prefix size minus the 5 reserved addresses (80 percent); network_metrics.vnet_utilization when a live collector ran | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/virtual-network-vnet-plan-design-arm) [VERIFY] | Azure Well-Architected Framework: RE-2 — Design for capacity; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-012 | 2 | medium | Routing & Transit | export | Spoke subnet has no default route through the hub firewall | vnets[].subnets[].route_table_name, route_tables[].routes[] | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) [VERIFY] | Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; Azure Security Benchmark: NS-4; CISA ZTMM v2: 3.1 Network Segmentation [VERIFY] |
| AZ-NET-013 | 1 | medium | Observability | live-only | Azure Firewall lacks Log Analytics diagnostic settings | observability.firewalls_with_diagnostics | [learn.microsoft.com](https://learn.microsoft.com/azure/firewall/firewall-diagnostics) [VERIFY] | Azure Well-Architected Framework: NS-3 — Deploy firewall at the edge of enterprise network; NIST CSF: DE.CM-1 — The network is monitored to detect potential cybersecurity events; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-014 | 2 | medium | Monitoring & Visibility | export | Flow log is enabled but Traffic Analytics is disabled | flow_logs[].traffic_analytics_enabled (networkwatchers/flowlogs rows; unknown when an export has none); observability.traffic_analytics_enabled when a live collector ran | [learn.microsoft.com](https://learn.microsoft.com/azure/network-watcher/traffic-analytics) [VERIFY] | Azure Well-Architected Framework: NS-2 — Monitor network security; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-015 | 1 | medium | Observability | live-only | Azure Bastion lacks session audit logging | observability.bastion_with_diagnostics | [learn.microsoft.com](https://learn.microsoft.com/azure/bastion/diagnostic-logs) [VERIFY] | Azure Well-Architected Framework: PA-2 — Avoid standing access for user accounts and permissions; NIST CSF: DE.CM-3 — Personnel activity is monitored; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-016 | 1 | high | Performance | live-only | ExpressRoute circuit bandwidth utilization exceeds 80% | network_metrics.er_circuit_metrics[] | [learn.microsoft.com](https://learn.microsoft.com/azure/expressroute/monitor-expressroute) [VERIFY] | Azure Well-Architected Framework: PE-3 — Monitor and optimize network performance; FedRAMP Moderate: CP-8 — Telecommunications Services; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-017 | 1 | critical | Network Protection | live-only | Active or recent DDoS attack detected on public IP resources | network_metrics.ddos_attack_events_24h | [learn.microsoft.com](https://learn.microsoft.com/azure/ddos-protection/ddos-protection-overview) [VERIFY] | Azure Well-Architected Framework: NS-4 — Protect applications from external network attacks; FedRAMP Moderate: SC-5 — Denial of Service Protection; HIPAA §164.312: (a)(2)(ii) — Contingency operations: protect ePHI availability during attack; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-018 | 1 | medium | Application Security | export | Front Door WAF policy is in Detection mode, not Prevention | front_door_waf_policies[].policy_mode | [learn.microsoft.com](https://learn.microsoft.com/azure/web-application-firewall/afds/afds-overview) [VERIFY] | Azure Well-Architected Framework: NS-4 — Protect applications from external network attacks; PCI-DSS 4.0: Req 1.3 — Restrict inbound and outbound traffic; FedRAMP Moderate: SC-7 — Boundary Protection; CISA ZTMM v2: 3.2 Traffic Management; CISA ZTMM v2: 4.0 Application and Workload Protection [VERIFY] |
| AZ-NET-019 | 2 | high | Performance | live-only | Application Gateway reports high backend latency or elevated failure rate | network_metrics.appgw_metrics[] | [learn.microsoft.com](https://learn.microsoft.com/azure/application-gateway/application-gateway-metrics) [VERIFY] | Azure Well-Architected Framework: RE-4 — Design for capacity; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-020 | 1 | critical | Remote Access | export | NSG allows RDP/SSH inbound from Internet | nsgs[].security_rules[] (Allow, Inbound, internet source, port 22 or 3389) | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview) [VERIFY] | Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; CIS Microsoft Azure Foundations Benchmark: 6.1 / 6.2 — RDP and SSH access restricted from the internet; PCI-DSS 4.0: Req 1.3 — Restrict inbound and outbound traffic; FedRAMP Moderate: SC-7 — Boundary Protection; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-021 | 1 | high | Network Segmentation | export | NSG wildcard allow-all rule | nsgs[].security_rules[] (Allow, any source, any port, any protocol) | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/network-security-groups-overview) [VERIFY] | Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; PCI-DSS 4.0: Req 1.2 — Network security controls configured and maintained; ISO 27001:2022: A.8.22 — Segregation of networks; FedRAMP Moderate: SC-7 — Boundary Protection; CISA ZTMM v2: 3.1 Network Segmentation [VERIFY] |
| AZ-NET-022 | 1 | medium | Routing & Transit | export | Route table default route to Internet | route_tables[].routes[] (0.0.0.0/0 → Internet) | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) [VERIFY] | Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; Azure Security Benchmark: NS-4; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-023 | 1 | informational | Routing & Transit | export | BGP route propagation disabled on route table | route_tables[].disable_bgp_route_propagation | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/virtual-networks-udr-overview) [VERIFY] | Azure Well-Architected Framework: RE-3 — Use redundant connectivity; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-024 | 1 | informational | DNS & Name Resolution | export | VNet uses custom DNS servers | vnets[].dns_servers | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/virtual-networks-name-resolution-for-vms-and-role-instances) [VERIFY] | Azure Well-Architected Framework: RE-3 — Use redundant connectivity; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-025 | 2 | medium | Application Security | export | Application Gateway WAF in Detection mode | application_gateways[].waf_mode (or the linked WAF policy's mode, per gateway, listener and path rule) | [learn.microsoft.com](https://learn.microsoft.com/azure/web-application-firewall/ag/ag-overview) [VERIFY] | Azure Well-Architected Framework: NS-4 — Protect applications from external network attacks; PCI-DSS 4.0: Req 1.3 — Restrict inbound and outbound traffic; CISA ZTMM v2: 3.2 Traffic Management; CISA ZTMM v2: 4.0 Application and Workload Protection [VERIFY] |
| AZ-NET-026 | 1 | medium | Resilience | export | Load balancer uses the Basic SKU | load_balancers[].sku_name | [learn.microsoft.com](https://learn.microsoft.com/azure/load-balancer/skus) [VERIFY] | Azure Well-Architected Framework: RE-3 — Use redundant connectivity; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-027 | 1 | medium | Resilience | export | Public IP uses the Basic SKU | public_ips[].sku_name | [learn.microsoft.com](https://learn.microsoft.com/azure/virtual-network/ip-services/public-ip-addresses) [VERIFY] | Azure Well-Architected Framework: RE-3 — Use redundant connectivity; Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-028 | 1 | high | Gateway | export | VPN gateway uses the Basic SKU | virtual_network_gateways[].sku_name (gateway_type Vpn) | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/about-gateway-skus) [VERIFY] | Azure Well-Architected Framework: RE-3 — Use redundant connectivity; FedRAMP Moderate: CP-8 — Telecommunications Services (redundancy); CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-029 | 1 | low | Gateway | export | VPN gateway is Generation 1 | virtual_network_gateways[].generation (gateway_type Vpn) | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/about-gateway-skus) [VERIFY] | Azure Well-Architected Framework: PE-3 — Monitor and optimize network performance; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-030 | 1 | high | Connectivity | export | Gateway connection is not Connected | virtual_network_gateways[].connections[].connection_status | [learn.microsoft.com](https://learn.microsoft.com/azure/vpn-gateway/vpn-gateway-troubleshoot-site-to-site-cannot-connect) [VERIFY] | Azure Well-Architected Framework: RE-3 — Use redundant connectivity; FedRAMP Moderate: CP-8 — Telecommunications Services; CISA ZTMM v2: 3.4 Network Resilience [VERIFY] |
| AZ-NET-031 | 1 | medium | Connectivity | export | Private endpoint connection is Pending | private_endpoints[].service_connections[].connection_state | [learn.microsoft.com](https://learn.microsoft.com/azure/private-link/private-endpoint-overview) [VERIFY] | Azure Well-Architected Framework: NS-1 — Establish network segmentation boundaries; CISA ZTMM v2: 3.1 Network Segmentation [VERIFY] |
| AZ-NET-032 | 1 | medium | Network Security | export | No Azure Firewall with VNets present | firewalls[], virtual_wans[].hubs[].azure_firewall_id, route_tables[].routes[] | [learn.microsoft.com](https://learn.microsoft.com/azure/firewall/overview) [VERIFY] | Azure Well-Architected Framework: NS-4 — Protect applications from external network attacks; Azure Well-Architected Framework: NS-3 — Deploy firewall at the edge of enterprise network; PCI-DSS 4.0: Req 1.3 — Restrict inbound and outbound traffic; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |
| AZ-NET-033 | 1 | low | Remote Access | export | No Azure Bastion with VNets present | bastion_hosts[] | [learn.microsoft.com](https://learn.microsoft.com/azure/bastion/bastion-overview) [VERIFY] | Azure Well-Architected Framework: PA-2 — Avoid standing access for user accounts and permissions; CISA ZTMM v2: 3.2 Traffic Management [VERIFY] |

## Texts

### AZ-BCDR-001 Azure Firewall is not zone-redundant

A single-zone firewall has no SLA protection against zonal failure; every flow routed through it is interrupted by a zone outage.

Remediation: Redeploy the firewall with zones=[1,2,3] and zone-redundant public IPs. A zonal outage would otherwise interrupt all inspected traffic.

Evidence: firewalls[].zones. Applies to: export.

### AZ-BCDR-002 VPN gateway runs in active-passive mode

Active-passive VPN gateways interrupt hybrid connectivity during failover and planned maintenance.

Remediation: Enable active-active mode (requires a second public IP and VpnGw2+ SKU) and BGP for automatic failover. Active-standby failover interrupts tunnels for up to 90 seconds on unplanned events.

Evidence: virtual_network_gateways[].active_active (gateway_type Vpn). Applies to: export.

### AZ-BCDR-003 Single ExpressRoute gateway terminates all circuit connectivity

All ExpressRoute private connectivity depends on a single gateway — a regional or gateway-level failure severs hybrid connectivity.

Remediation: Deploy a second ExpressRoute gateway in another region (or a zone-redundant SKU plus VPN failover) so a gateway failure does not sever all on-premises connectivity.

Evidence: express_route_circuits[], virtual_network_gateways[gateway_type=ExpressRoute]. Applies to: export.

### AZ-BCDR-004 Azure Firewall is a single point of failure for the tenant footprint

If spoke traffic is force-tunneled through one firewall, a firewall outage halts east-west and internet-bound traffic for the entire footprint.

Remediation: Deploy the firewall zone-redundant (zones=[1,2,3]) and define a documented bypass/failover runbook. For multi-region footprints, evaluate a secured-hub-per-region design (Azure Firewall in each regional hub or vWAN secured hubs).

Evidence: firewalls[] and vnets[] across every unblocked subscription. Applies to: export.

### AZ-BCDR-005 Virtual network gateway is not zone-redundant

A zonal failure would take down all tunnels/circuit connectivity terminating on this gateway.

Remediation: Migrate to an AZ SKU (e.g. VpnGw2AZ / ErGw2AZ) deployed with zones=[1,2,3] and zone-redundant public IPs.

Evidence: virtual_network_gateways[].zones (non-Basic SKUs). Applies to: export.

### AZ-BCDR-006 Application Gateway is not zone-redundant

A zonal outage interrupts every listener on a gateway that is not spread across zones.

Remediation: Redeploy the v2 gateway with zones=[1,2,3] and a zone-redundant Standard public IP for its frontend.

Evidence: application_gateways[].zones (v2 SKUs). Applies to: export.

### AZ-BCDR-007 Standard load balancer is not zone-redundant

A zonal outage takes the frontend with it when it is pinned to one zone or to none.

Remediation: Configure the frontend IP as zone-redundant (zones=[1,2,3]) and spread the backend pool across zones.

Evidence: load_balancers[].zones (Standard SKU). Applies to: export.

### AZ-COST-001 Orphaned public IP incurs charges with no workload

A public IP is billed while unattached.

Remediation: Delete the unassociated public IP if no longer needed, or document the reservation intent in resource tags. Use Azure Policy to alert on orphaned public IPs.

Evidence: public_ips[].associated_resource_type. Applies to: export.

### AZ-COST-002 Gateway billed but moved zero traffic in 24 hours

An idle gateway continues to accrue hourly charges.

Remediation: Confirm the gateway is still required. If its tunnels are unused, decommission the gateway and its public IPs; if traffic belongs on them, investigate tunnel and routing health.

Evidence: network_metrics.gateway_metrics[].ingress_bytes_24h / egress_bytes_24h. Applies to: live-only.

### AZ-COST-003 VPN gateway SKU is oversized for observed traffic

A smaller SKU on the same ladder serves the observed peak.

Remediation: Resize the VPN gateway to the next smaller SKU on the same ladder after reviewing 30 days of utilisation and planned growth; the resize interrupts connectivity briefly, so schedule a window.

Evidence: network_metrics.gateway_metrics[].utilization_pct (gateway_type Vpn). Applies to: live-only.

### AZ-COST-004 NAT gateway has no associated subnets

An unattached NAT gateway is billed hourly while providing no egress path.

Remediation: Associate the NAT gateway with the subnets that need predictable outbound SNAT, or delete it (and its public IPs) if it is no longer required.

Evidence: nat_gateways[].associated_subnet_ids. Applies to: export.

### AZ-COST-005 Azure Firewall billed while processing zero traffic

A deployed firewall accrues hourly charges regardless of traffic.

Remediation: Verify routing actually sends traffic through this firewall (see AZ-NET-009). If the firewall is genuinely unused, decommission it; if it protects intermittent workloads, consider Firewall Basic or stop/start automation.

Evidence: network_metrics.firewall_metrics[] rule hit counters. Applies to: live-only.

### AZ-NET-001 VNet does not have DDoS Protection enabled

The VNet has no DDoS Protection plan attached, so its public endpoints get only the platform's basic infrastructure protection.

Remediation: Attach a DDoS Network Protection plan to the VNet, or enable DDoS IP Protection on the public IPs that face the internet.

Evidence: vnets[].ddos_protection_enabled. Applies to: export.

### AZ-NET-002 Subnet has no Network Security Group

The subnet has no network security group, so nothing filters the traffic into or out of the workloads on it.

Remediation: Create a network security group with deny-by-default rules and associate it with the subnet, or with every network interface on it.

Evidence: vnets[].subnets[].nsg_id. Applies to: export.

### AZ-NET-003 Azure Firewall Threat Intelligence mode is not set to Deny

The firewall's threat intelligence mode is Alert or Off, so traffic to and from known malicious IP addresses and domains is logged or ignored, not blocked.

Remediation: Set threat intelligence to Deny on the firewall policy (or on the firewall itself when no policy is linked), after reviewing the alert log for allowlist entries.

Evidence: firewalls[].threat_intel_mode (or the linked firewall policy's). Applies to: export.

### AZ-NET-004 Single ExpressRoute circuit — no redundancy

The subscription has one ExpressRoute circuit, so a circuit or provider outage removes its private connectivity to on-premises.

Remediation: Add a second circuit in a different peering location, or a site-to-site VPN as a failover path, and advertise the same prefixes over both.

Evidence: express_route_circuits[]. Applies to: export (count-based; works without a properties column).

### AZ-NET-005 VNet peering allows gateway transit but VNet has no gateway

A peering on the VNet advertises gateway transit, but the VNet has no virtual network gateway, so peered VNets that rely on it have no route to on-premises.

Remediation: Turn off gateway transit on the peering, or deploy the gateway in this VNet and set the peered VNets to use remote gateways.

Evidence: vnets[].peerings[].allow_gateway_transit, virtual_network_gateways[].subnet_id. Applies to: export.

### AZ-NET-006 VNet has no NSG flow logs enabled

No flow log targets the VNet, so the traffic it carries leaves no record for incident investigation or traffic analysis.

Remediation: Create a VNet flow log in Network Watcher for the VNet, send it to a storage account and enable Traffic Analytics on it.

Evidence: vnets[].flow_logs_enabled (an export: networkwatchers/flowlogs rows projected onto the VNet). Applies to: export.

### AZ-NET-007 Application Gateway WAF is disabled

The Application Gateway, or one of its listeners or path rules, runs without a web application firewall: neither the inline WAF setting nor the WAF policy that applies there is enabled, so HTTP requests reach the backends uninspected.

Remediation: Link a WAF policy in Prevention mode with the current OWASP core rule set to the gateway (WAF_v2 SKU), or enable the inline WAF configuration.

Evidence: application_gateways[].waf_enabled (or the linked WAF policy's state, per gateway, listener and path rule). Applies to: export.

### AZ-NET-008 Virtual Network Gateway utilization exceeds 80%

Azure Monitor reports the gateway's bandwidth utilisation above 80 percent, so the tunnels and connections through it are near the gateway's throughput limit.

Remediation: Resize the gateway to the next SKU, or split connections across a second gateway, and review the utilisation trend over 30 days.

Evidence: network_metrics.gateway_metrics[].utilization_pct. Applies to: live-only.

### AZ-NET-009 Azure Firewall with no rule hits or no processed data

Azure Monitor reports zero rule hits, or zero data processed, for the firewall in the 24-hour metric window.

Remediation: Add 0.0.0.0/0 routes with the firewall's private IP as the next hop on the spoke subnets and confirm the hub peering forwards traffic; if the firewall is no longer needed, decommission it.

Evidence: network_metrics.firewall_metrics[]. Applies to: live-only.

### AZ-NET-010 Load Balancer SNAT port utilization exceeds 80%

The load balancer used more than 80 percent of its SNAT ports in the metric window, so new outbound connections fail once the ports run out.

Remediation: Attach a NAT gateway to the backend subnets for outbound traffic, or add outbound rules with more public IPs and a larger port allocation per instance.

Evidence: network_metrics.lb_metrics[].snat_port_utilization_pct. Applies to: live-only.

### AZ-NET-011 Subnet address space is close to exhaustion

The subnet's IP configurations use 80 percent or more of its usable addresses, so there is little room for new network interfaces, scaling or private endpoints.

Remediation: Add an address prefix to the subnet, or move workloads to a larger subnet, and plan address space with growth in mind.

Evidence: vnets[].subnets[].ip_configuration_count against the prefix size minus the 5 reserved addresses (80 percent); network_metrics.vnet_utilization when a live collector ran. Applies to: export.

### AZ-NET-012 Spoke subnet has no default route through the hub firewall

A subnet in a spoke VNet has no route table, or a route table without a 0.0.0.0/0 route to a virtual appliance, so its internet-bound traffic bypasses the hub firewall.

Remediation: Associate a route table with the subnet that sends 0.0.0.0/0 to the hub firewall's private IP, and keep the BGP propagation setting consistent with the hub design.

Evidence: vnets[].subnets[].route_table_name, route_tables[].routes[]. Applies to: export.

### AZ-NET-013 Azure Firewall lacks Log Analytics diagnostic settings

One or more Azure Firewalls send no diagnostic logs to a Log Analytics workspace, so their rule and threat intelligence logs are not kept.

Remediation: Add a diagnostic setting on each firewall that sends the firewall log categories to a Log Analytics workspace, and set a retention period.

Evidence: observability.firewalls_with_diagnostics. Applies to: live-only.

### AZ-NET-014 Flow log is enabled but Traffic Analytics is disabled

A flow log is enabled without Traffic Analytics, so the flows are stored but not aggregated into the traffic view.

Remediation: Enable Traffic Analytics on the flow log and point it at a Log Analytics workspace.

Evidence: flow_logs[].traffic_analytics_enabled (networkwatchers/flowlogs rows; unknown when an export has none); observability.traffic_analytics_enabled when a live collector ran. Applies to: export.

### AZ-NET-015 Azure Bastion lacks session audit logging

One or more Bastion hosts send no diagnostic logs to a Log Analytics workspace, so the RDP and SSH sessions through them leave no audit trail.

Remediation: Add a diagnostic setting on each Bastion host that sends the BastionAuditLogs category to a Log Analytics workspace.

Evidence: observability.bastion_with_diagnostics. Applies to: live-only.

### AZ-NET-016 ExpressRoute circuit bandwidth utilization exceeds 80%

The ExpressRoute circuit's bandwidth utilisation is above 80 percent of its provisioned bandwidth in the metric window.

Remediation: Increase the circuit bandwidth with the provider, or add a circuit and spread traffic across both.

Evidence: network_metrics.er_circuit_metrics[]. Applies to: live-only.

### AZ-NET-017 Active or recent DDoS attack detected on public IP resources

Azure Monitor reported an active DDoS attack on one or more public IPs in the last 24 hours.

Remediation: Review the DDoS mitigation reports and flow logs for the affected IPs, confirm a DDoS Protection plan covers them, and open a support case if the mitigation did not hold.

Evidence: network_metrics.ddos_attack_events_24h. Applies to: live-only.

### AZ-NET-018 Front Door WAF policy is in Detection mode, not Prevention

The Front Door WAF policy runs in Detection mode, so requests that match its rules are logged and still forwarded to the origin.

Remediation: Switch the policy to Prevention mode after reviewing the detection log for false positives, and keep the managed rule set current.

Evidence: front_door_waf_policies[].policy_mode. Applies to: export.

### AZ-NET-019 Application Gateway reports high backend latency or elevated failure rate

The Application Gateway's average backend latency is above 2000 ms, or more than 5 percent of its requests failed, in the last 24 hours.

Remediation: Check backend health and the health probe, raise the backend pool or the gateway's autoscale limits, and review the access log for the failing requests.

Evidence: network_metrics.appgw_metrics[]. Applies to: live-only.

### AZ-NET-020 NSG allows RDP/SSH inbound from Internet

An NSG rule allows inbound traffic on port 22 or 3389 from any internet source, so the management ports of every resource behind it are reachable from the internet.

Remediation: Remove the internet source from the rule. Use Azure Bastion for browser-based access, or restrict the source to corporate IP ranges, and use just-in-time VM access where Microsoft Defender for Cloud is enabled.

Evidence: nsgs[].security_rules[] (Allow, Inbound, internet source, port 22 or 3389). Applies to: export.

### AZ-NET-021 NSG wildcard allow-all rule

An NSG rule allows traffic from any source on every port and protocol, so the NSG applies no filtering to the flows the rule matches.

Remediation: Replace the wildcard rule with rules that permit only the required source ranges, ports and protocols; deny by default and allow explicitly.

Evidence: nsgs[].security_rules[] (Allow, any source, any port, any protocol). Applies to: export.

### AZ-NET-022 Route table default route to Internet

A route table sends 0.0.0.0/0 straight to the internet, so traffic from its subnets reaches the internet without passing a firewall or network virtual appliance.

Remediation: Point the default route at the Azure Firewall or NVA private IP for centralised egress inspection; keep a direct Internet next hop only on dedicated egress subnets with a documented reason.

Evidence: route_tables[].routes[] (0.0.0.0/0 → Internet). Applies to: export.

### AZ-NET-023 BGP route propagation disabled on route table

A route table has BGP route propagation turned off, so routes learned from VPN or ExpressRoute gateways are not added to its subnets.

Remediation: Enable BGP route propagation on the route table, or add a static route for every on-premises prefix the subnets need.

Evidence: route_tables[].disable_bgp_route_propagation. Applies to: export.

### AZ-NET-024 VNet uses custom DNS servers

The VNet uses custom DNS servers, so name resolution for private endpoints and Azure services depends on those servers forwarding to Azure DNS.

Remediation: Configure the custom DNS servers to forward the Azure private DNS zones to 168.63.129.16 and make them highly available, or use Azure DNS Private Resolver.

Evidence: vnets[].dns_servers. Applies to: export.

### AZ-NET-025 Application Gateway WAF in Detection mode

The Application Gateway's WAF, inline or through the WAF policy linked to the gateway or to one of its listeners or path rules, runs in Detection mode, so matching requests are logged and still forwarded to the backends.

Remediation: Switch the WAF policy to Prevention mode after reviewing the detection log for false positives, and keep the OWASP core rule set current.

Evidence: application_gateways[].waf_mode (or the linked WAF policy's mode, per gateway, listener and path rule). Applies to: export.

### AZ-NET-026 Load balancer uses the Basic SKU

The load balancer uses the Basic SKU, which has no SLA, no availability-zone support and was retired by Microsoft on 30 September 2025.

Remediation: Upgrade the load balancer to the Standard SKU and upgrade its public IPs with it.

Evidence: load_balancers[].sku_name. Applies to: export.

### AZ-NET-027 Public IP uses the Basic SKU

The public IP uses the Basic SKU, which is open by default, not zone-redundant and was retired by Microsoft on 30 September 2025.

Remediation: Upgrade the public IP to the Standard SKU and attach a network security group to the resource it fronts.

Evidence: public_ips[].sku_name. Applies to: export.

### AZ-NET-028 VPN gateway uses the Basic SKU

The VPN gateway uses the Basic SKU, which has no SLA and supports neither BGP, active-active mode nor availability zones.

Remediation: A Basic gateway cannot be resized in place. Remove its connections, delete the Basic gateway, create the replacement on a supported AZ SKU (VpnGw1AZ or higher; new non-AZ VpnGw gateways are no longer permitted), then recreate the connections with the on-premises devices; the tunnels are down for the whole sequence.

Evidence: virtual_network_gateways[].sku_name (gateway_type Vpn). Applies to: export.

### AZ-NET-029 VPN gateway is Generation 1

The VPN gateway is Generation 1, whose SKUs top out at 1.25 Gbps aggregate throughput; Generation 2 SKUs reach 10 Gbps.

Remediation: Resize the gateway to a Generation 2 SKU (VpnGw2 to VpnGw5, or their AZ variants) in a maintenance window.

Evidence: virtual_network_gateways[].generation (gateway_type Vpn). Applies to: export.

### AZ-NET-030 Gateway connection is not Connected

A gateway connection reports a status other than Connected, so the tunnel to its remote network is down.

Remediation: Check the connection in the portal and the on-premises device logs; confirm the pre-shared key, the IKE parameters and that UDP 500 and 4500 are allowed.

Evidence: virtual_network_gateways[].connections[].connection_status. Applies to: export.

### AZ-NET-031 Private endpoint connection is Pending

A private endpoint connection is in the Pending state, so traffic to the target service does not use the private path until the connection is approved.

Remediation: Approve the pending connection on the target resource's private endpoint connections page, after confirming the request comes from a subscription you own.

Evidence: private_endpoints[].service_connections[].connection_state. Applies to: export.

### AZ-NET-032 No Azure Firewall with VNets present

The subscription has VNets but no Azure Firewall, no secured Virtual WAN hub and no default route to a network virtual appliance, so its traffic passes no central inspection point.

Remediation: Deploy Azure Firewall (Standard or Premium) in a hub VNet or a secured Virtual WAN hub, route spoke subnets through it with UDRs, and set Threat Intelligence to Deny.

Evidence: firewalls[], virtual_wans[].hubs[].azure_firewall_id, route_tables[].routes[]. Applies to: export.

### AZ-NET-033 No Azure Bastion with VNets present

The subscription has VNets but no Azure Bastion host, so RDP and SSH access to its VMs needs a public IP, a VPN or a just-in-time path.

Remediation: Deploy Azure Bastion (Standard SKU) for RDP and SSH access without exposing the VMs to the internet.

Evidence: bastion_hosts[]. Applies to: export (count-based; works without a properties column).

