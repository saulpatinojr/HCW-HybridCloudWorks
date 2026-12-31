# Check Kubernetes files before a cluster does

This folder is the starting point of the lab "Kubernetes manifests and a Helm
chart, checked offline". Follow the steps on the lab's page. No cluster is
needed, and nothing in this folder is sent to one.

- `manifests/web.yaml`: a Deployment and a Service, written by hand.
- `chart/`: the same two objects as a Helm chart. `chart/values.yaml` holds
  the values and `chart/templates/` holds the text they are put into.

The web address in the `image` lines is made up. Nothing here downloads it.
