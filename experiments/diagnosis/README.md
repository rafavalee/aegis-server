# Measuring the assisted diagnosis

The diagnosis proposes causes. This folder measures how often they match causes that are known because we provoked them.

## Observation of 29 December 2026

Dashboard `9a2d475`, before any rule change. 22 incidents in 18 groups.

| Outcome | Groups |
| --- | ---: |
| Cause known to the operator, and proposed correctly | 1 |
| Operator does not know the cause | 1 |
| Cause not labelled | 16 |

The known case was a planned Wi-Fi loss at about 17:00. All three public sites failed and the diagnosis proposed the shared path to the Internet. One labelled case cannot support an accuracy rate.

13 of the 18 groups are only a request peak on the same site. "More traffic" restates that notice, so it is not counted as a correct diagnosis. The request counts explain them. One visit to that site makes 100 to 230 requests, and each 15-minute window is read three times, which matches the 15-minute length of most of these incidents. The old limit was 100 requests. Over 24 hours of real counts it was crossed 10 times, and a limit of 300 or more would not have been. The new limit is 500. One day of data cannot show how it behaves under real abuse.

An earlier version wrongly linked one of those peaks to a dashboard update. That rule was corrected before this observation.

## Controlled trial

The accepted answers were fixed in `medir.mjs` before the first run. Rules must not change between the trial and its measurement.

| Trial | Fault | Accepted proposal |
| --- | --- | --- |
| filtro | Pi-hole filtering paused | Filtering paused |
| site | Portfolio container stopped | Failure of that application, or a container change |
| rede | Nexus collector timer stopped | Network collection stopped |
| sobreposto | Portfolio stopped and filtering paused together | Both causes, kept separate |

```bash
sudo bash ensaio.sh todos    # about 90 minutes, restores after each fault
sudo bash ensaio.sh repor    # restores everything now
```

Each restoration is scheduled in systemd before the fault starts. Results count as correct, partial, wrong, without a cause, or not detected. Extra proposals are reported separately. Provoked faults are simpler than real ones, so the result does not predict real accuracy.
