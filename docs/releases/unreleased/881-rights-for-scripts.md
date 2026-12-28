## Improved

- API tokens need the permission `rights:automate` to change the owner of a folder, dashboard or
  analysis, to make a folder restricted or open, and to create a team space, as they already do for
  members, roles and teams. **If a script of yours does this today, give the role of its service
  account that permission before the update.** Provisioning from files is not affected.
- A server admin in an organization without being a member confirms such a change on the spot.
