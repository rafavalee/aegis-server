# Aegis Firewall Configuration

Firewall: UFW

## Security policy

- Deny incoming connections by default.
- Allow outgoing connections.
- Restrict SSH access to the authorized local network.
- Keep internal application ports unpublished whenever possible.

## Example configuration

sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 192.0.2.0/24 to any port 22 proto tcp
sudo ufw enable

Adapt the subnet to the deployment environment.

## Turning it on without losing SSH

```bash
sudo bash infrastructure/security/firewall.sh ver
sudo bash infrastructure/security/firewall.sh ligar      # turns itself off after 3 minutes
sudo bash infrastructure/security/firewall.sh confirmar  # after a second SSH session works
```

It allows SSH, DNS and MQTT from the home network, and everything from Tailscale. It does nothing if UFW is already active. Ports published by Docker bypass UFW: bind them to loopback or to one address.
