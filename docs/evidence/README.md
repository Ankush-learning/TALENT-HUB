# Lab 7 Security Evidence Archive

This directory stores actual, unedited command outputs collected during the Laboratory 7 AI-Assisted Security Review of TalentHub.

| File | Description |
|---|---|
| [`semgrep-before.txt`](semgrep-before.txt) | Baseline Semgrep (`1.187.0`) scan prior to corrections (2 blocking findings) |
| [`npm-audit-before.txt`](npm-audit-before.txt) | Baseline `npm audit` report prior to corrections (3 vulnerabilities: 1 High, 2 Moderate) |
| [`license-summary-before.txt`](license-summary-before.txt) | Baseline `npx license-checker --summary` output |
| [`semgrep-after.txt`](semgrep-after.txt) | Post-correction Semgrep scan (`jwt-exposed-data` resolved; 1 documented false positive for `csrf-csrf`) |
| [`npm-audit-after.txt`](npm-audit-after.txt) | Post-correction `npm audit` report (**0 vulnerabilities**) |
| [`license-summary-after.txt`](license-summary-after.txt) | Post-correction `npx license-checker --summary` output (101 permissive OSS deps) |
| [`unit-tests.txt`](unit-tests.txt) | Output of `npm run test:unit` (7/7 passing) |
| [`security-tests.txt`](security-tests.txt) | Output of `npm run test:security` — Lab 7 Part C1 verification suite (10/10 passing) |
| [`regression-tests.txt`](regression-tests.txt) | Output of `npm run test:regression` — Lab 7 Part C3 regression suite (4/4 multi-step journeys passing) |

No personal data, credentials, `.env` values, or private keys are included in these artifacts.
