## Fixed

- **Changing the secrets key on Windows.** After `kalzit secrets rotate` in an elevated PowerShell,
  the service starts again. Before, it could not open the new key file and stopped with "Access is
  denied". The same is fixed for plugins after `kalzit backup restore`, and for Kalzit started once as
  administrator on the service's data folder.
- If a file in the data folder is still closed to the service, the start names the `icacls` command
  that opens it, in the Windows event log too. Installing this version's MSI package repairs it as
  well ([Installation](../../guide/installation.md)).

## Checklist for Windows (manual)

- In an elevated PowerShell: `Stop-Service Kalzit`, `kalzit.exe secrets rotate`,
  `Start-Service Kalzit`. The service runs, and a data source with a stored password still answers.
