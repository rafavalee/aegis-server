# Trial: controlled recovery

One real fault from beginning to end. The script stops the portfolio container, waits until the dashboard reports the incident and proposes an action, asks a person to approve it in the terminal, runs that one action and waits for the incident to close.

```bash
sudo bash experiments/autonomy/ensaio.sh
sudo bash experiments/autonomy/ensaio.sh repor   # puts everything back
```

Before the fault, systemd schedules the site to start again after 45 minutes, even if the script or the SSH session dies. Authorisation is removed at the end.

## 30 December 2026, first run on the server

| Stage | Time since the fault |
| --- | ---: |
| Portfolio container stopped on purpose | 0 |
| Incident opened and Telegram notice | about 6 min |
| Proposal shown in the terminal | 1005 s |
| Approved by a person, restarted and confirmed | 1044 s |
| Incident closed by the public probe | 1325 s |

The approved step took 39 s, including the decision, the restart and seven healthy readings in a row. Most of the time before it is deliberate: two readings to confirm the fault and ten minutes for the site to recover by itself. The first version of the rule would have refused, because it looked for the site only among running containers. This was found while preparing the trial and corrected before it.

![Telegram notices of the trial: container out, urgent incident, container in, incident closed](../../docs/assets/screenshots/autonomy-trial-telegram.webp)

## What it measures

It records four times: fault, proposal, recovery and closing. The time until recovery includes the person's decision, so it measures the whole process and not the software alone. One trial does not support a general figure.
