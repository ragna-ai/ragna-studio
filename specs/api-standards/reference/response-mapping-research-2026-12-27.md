---
type: reference
---

# Where to map API responses (research, 2026-12-27)

Reference doc, not a PRD. Question for #684: does the service or the controller call `to<Name>Response`?
Outcome: the controller, see [Response mappers](../prd.md#response-mappers).

## What others do

| Source                   | Mapper lives in          | Called by                                 |
| ------------------------ | ------------------------ | ----------------------------------------- |
| [Laravel docs][1]        | `app/Http/Resources`     | Route or controller                       |
| [Koel][2] (Laravel)      | `app/Http/Resources`     | Controller, around the service's result   |
| [Monica][3] (Laravel)    | `app/Http/Resources`     | Controller, after an action class ran     |
| [Outline][4] (Koa)       | `server/presenters`      | Route handler                             |
| [Immich][5] (NestJS)     | `server/src/dtos`        | Service; the controller passes it through |
| [Cal.com v2][6] (NestJS) | Separate output services | Service; the controller adds the envelope |

All six keep the mapper out of the controller file. Fowler advises to
[start with a service layer whose methods deal in domain objects][7].

## What to copy and what to avoid

- Laravel's `whenLoaded` leaves loading to the controller, so a resource doesn't cause N+1 queries.
- Koel's `PlaylistResource` resolves services inside `toArray`. A mapper that can load data can run once per
  list item. Ours stay synchronous and take loaded data only.

## In this repo

- `getTask` serves the task controller and `task-run.service.ts`. If it returned a response, the run logic
  would depend on the API shape.
- `toAgentDetailResponse` is async: it resolves the lock actions. That lookup would stay in the service.
- `toCommentResponse` needs the viewer for `canEdit` and `canDelete`. The service uses the same rules to reject
  a request, so they stay there and the mapper receives their result.

[1]: https://laravel.com/docs/12.x/eloquent-resources
[2]: https://github.com/koel/koel/blob/master/app/Http/Controllers/API/PlaylistController.php
[3]: https://github.com/monicahq/monica/blob/main/app/Http/Controllers/Api/GroupController.php
[4]: https://github.com/outline/outline/blob/main/server/routes/api/groups/groups.ts
[5]: https://github.com/immich-app/immich/blob/main/server/src/services/album.service.ts
[6]: https://github.com/calcom/cal.com/blob/main/apps/api/v2/src/platform/bookings/2024-08-13/controllers/bookings.controller.ts
[7]: https://martinfowler.com/bliki/LocalDTO.html
