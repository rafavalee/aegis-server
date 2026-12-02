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
sudo ufw allow from 192.168.1.0/24 to any port 22 proto tcp
sudo ufw enable

Adapt the subnet to the deployment environment.
