# AEGIS — Web Hosting Infrastructure

AEGIS extends its private infrastructure with
self-hosted web applications and secure remote access.

## Architecture

- Debian Linux
- Docker and Docker Compose
- Caddy web server and reverse proxy
- Cloudflare Tunnel
- HTTPS
- Persistent application storage

## Production Applications

### Rafaelvale.dev

Professional portfolio hosted on AEGIS.

- Public website
- Containerized deployment
- Cloudflare Tunnel
- HTTP security headers
- Content Security Policy
- Sensitive path protection
- Independent GitHub repository

Repository:
https://github.com/rafavalee/rafaelvale.dev

Website:
https://rafaelvale.dev

### Cherie Studio

Private business management application supporting
the daily operations of a jewellery business.

- Containerized application and database
- Private application gateway
- Persistent data storage
- Automatic container restart policies
- Production deployment

Application source code, business data and production
credentials are intentionally excluded from this repository.

## Security

The infrastructure uses layered security controls,
including Cloudflare protection, HTTPS, firewall rules
and restricted remote administration.

HTTP security tests confirmed that requests to common
sensitive paths on the portfolio were rejected with
HTTP 403, while the homepage remained accessible.

These tests do not constitute a complete security audit.

## Recovery

Automatic container restart policies are configured
for critical business services.

Chérie V3 backs up PostgreSQL, roles and deployment files. The PC receives encrypted copies. See [recovery evidence](../../docs/RECOVERY.md) for the scope of each rehearsal.

## Repository Policy

Production credentials, private configurations, database
contents, customer information and runtime data must
never be committed to this public repository.
