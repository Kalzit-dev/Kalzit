## Improved

- When nobody gets in any more, `kalzit signin-page reset` on the server puts the sign-in page back to the standard without signing in, and `KALZIT_SIGNIN_PAGE=default` ignores its design as long as it is set. Remove the variable before going back to version 0.9.1 ([when signing in does not work](../../guide/account-security.md)).

## Checklist for Windows (manual)

- Run `kalzit.exe signin-page reset` in an administrator console while the service runs: it answers that the page is back to the standard, and within 30 seconds the sign-in page shows it.
