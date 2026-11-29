# FocusFlow Digital Wellbeing 2.0 — Windows Validation Kit

Compatible with **Windows PowerShell 5.1+** and **PowerShell 7+** on Windows 10/11 (`x64` / `arm64`).

## Isolation Guarantees
- Uses dedicated test host names:
  - `com.focusflow.wellbeing.phase9test.chrome`
  - `com.focusflow.wellbeing.phase9test.edge`
- Uses `%TEMP%\ff-phase9-*` for temporary manifests, SQLite DBs, and logs.
- Never modifies `HKLM:`, production `com.focusflow.wellbeing` registrations, or `%LOCALAPPDATA%\FocusFlow\DigitalWellbeing`.

## Quick Start
```powershell
cd desktop-companion\windows-validation
powershell -ExecutionPolicy Bypass -File .\run-all.ps1
```

