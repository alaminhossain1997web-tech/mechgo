# PothSeba Ride Sharing MVP: Frontend Integration Contract

This guide describes the implemented backend contract. The local API base is `http://localhost:8000/api/v1` when `PORT=8000` and `BASE_URL=/api/v1`. Replace it with the deployed backend origin and configured `BASE_URL` in the frontend.

Every HTTP endpoint below requires the existing access JWT:

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

Responses use `{ "success": true, "data": ... }` on success. Errors use `{ "success": false, "message": "..." }`. Common errors include 401 for missing/invalid authentication, 403 for an unsupported role or failed Rider eligibility, 404 for a missing ride/resource, 409 for an invalid state or unavailable ride, and 500 for an unexpected backend failure. Redis location reads/updates can return 503 when Redis is unavailable.

## Roles and lifecycle

- `User` and `Rider` accounts may request rides as passengers.
- Only an authenticated `Rider` whose Driver Information has `verificationStatus: "approved"` may go online, see offered requests, accept/reject requests, and provide rides.
- Technician accounts cannot use Ride Sharing endpoints or join Ride Sharing rooms.
- A Rider can accept only a request that was offered to that Rider. The first successful acceptance changes the ride out of `searching`; concurrent/late accepts receive 409.
- Main status path: `searching → accepted → arriving → arrived → started → completed`. A passenger can cancel in `searching`, `accepted`, `arriving`, or `arrived`; the assigned Rider can cancel in `accepted`, `arriving`, or `arrived`. Completed rides cannot be cancelled.
- Coordinates in request bodies use `{ "latitude": number, "longitude": number }`. Latitude must be -90 through 90 and longitude -180 through 180.

## Rider availability and request inbox

### `PATCH /rides/rider/online`

Rider only; Driver Information must be approved. No request body.

```json
{}
```

```json
{
  "success": true,
  "data": {
    "_id": "665000000000000000000011",
    "rideOnline": true,
    "rideAvailable": true,
    "rideLocation": null
  }
}
```

Returns 409 if this Rider has an active ride. Going online does not set a GPS location; publish one with the location endpoint.

### `PATCH /rides/rider/offline`

Rider only. No request body. Going offline disables new requests; it does not cancel an active ride.

```json
{}
```

```json
{
  "success": true,
  "data": {
    "_id": "665000000000000000000011",
    "rideOnline": false,
    "rideAvailable": false,
    "rideLocation": { "type": "Point", "coordinates": [90.3687, 23.8069] }
  }
}
```

### `PATCH /rides/rider/location`

Approved Rider who is already online. Updates the Rider's single current discovery position on the User document; it is not a history.

```json
{ "latitude": 23.8069, "longitude": 90.3687 }
```

```json
{
  "success": true,
  "data": {
    "_id": "665000000000000000000011",
    "rideOnline": true,
    "rideAvailable": true,
    "rideLocation": { "type": "Point", "coordinates": [90.3687, 23.8069] },
    "rideLocationUpdatedAt": "2026-12-30T08:30:00.000Z"
  }
}
```

### `GET /rides/rider/status`

Rider only. No request body.

```json
{
  "success": true,
  "data": {
    "_id": "665000000000000000000011",
    "rideOnline": true,
    "rideAvailable": true,
    "rideLocation": { "type": "Point", "coordinates": [90.3687, 23.8069] },
    "rideLocationUpdatedAt": "2026-12-30T08:30:00.000Z",
    "driverInformationApproved": true
  }
}
```

### `GET /rides/rider/requests`

Approved, online, available Rider only. No request body. Returns up to 50 rides offered to this Rider, oldest request first. Offline/unavailable Riders receive an empty array.

```json
{
  "success": true,
  "data": [
    {
      "_id": "665000000000000000000101",
      "passenger": "665000000000000000000001",
      "rider": null,
      "pickupLocation": { "type": "Point", "coordinates": [90.3687, 23.8069] },
      "destinationLocation": { "type": "Point", "coordinates": [90.412, 23.7806] },
      "pickupAddress": "Pickup address",
      "destinationAddress": "Destination address",
      "estimatedDistance": 5.34,
      "estimatedDuration": 13,
      "estimatedFare": 157,
      "estimateType": "straight_line",
      "status": "searching",
      "paymentMethod": "cash",
      "paymentStatus": "unpaid",
      "requestedAt": "2026-12-30T08:30:00.000Z"
    }
  ]
}
```

Internal `notifiedRiders` and `rejectedRiders` fields are omitted from ride responses.

### `GET /rides/history/passenger?page=1&limit=20`

Authenticated User or Rider acting as a passenger. Query parameters are optional; `page` defaults to 1 and `limit` defaults to 20 (maximum 100). The server always filters by the authenticated account's passenger ID.

```json
{
  "success": true,
  "data": {
    "rides": [
      {
        "_id": "665000000000000000000101",
        "passenger": "665000000000000000000001",
        "rider": "665000000000000000000011",
        "status": "completed",
        "pickupLocation": { "type": "Point", "coordinates": [90.3687, 23.8069] },
        "destinationLocation": { "type": "Point", "coordinates": [90.412, 23.7806] },
        "pickupAddress": "Pickup address",
        "destinationAddress": "Destination address",
        "estimatedDistance": 5.34,
        "estimatedDuration": 13,
        "estimatedFare": 157,
        "finalDistance": 5.34,
        "finalDuration": 15,
        "finalFare": 157,
        "paymentMethod": "cash",
        "paymentStatus": "paid",
        "requestedAt": "2026-12-30T08:30:00.000Z",
        "completedAt": "2026-12-30T08:50:00.000Z",
        "cancelledAt": null
      }
    ],
    "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  }
}
```

### `GET /rides/history/rider?page=1&limit=20`

Rider account only. Same query parameters and response shape as passenger history; the server filters by the authenticated Rider's assigned ride ID. Both history endpoints sort newest request first. `page` must be a positive integer and `limit` must be 1 through 100.

## Passenger ride request

### `POST /rides/request`

Authenticated User or Rider acting as passenger. `paymentMethod` is optional and defaults to `cash`. Client-supplied fare fields are ignored.

```json
{
  "pickupLocation": { "latitude": 23.8069, "longitude": 90.3687 },
  "destinationLocation": { "latitude": 23.7806, "longitude": 90.412 },
  "pickupAddress": "Pickup address",
  "destinationAddress": "Destination address",
  "paymentMethod": "cash"
}
```

```json
{
  "success": true,
  "data": {
    "rideId": "665000000000000000000101",
    "status": "searching",
    "estimatedDistance": 5.34,
    "estimatedDuration": 13,
    "estimatedFare": 157,
    "estimateType": "straight_line",
    "paymentMethod": "cash"
  }
}
```

Returns 409 if no approved, online, available Rider with a fresh position is within 2 km. The backend currently calculates Haversine straight-line distance, not road distance. Duration and fare are MVP estimates. The `ride:request:new` event is sent to eligible Rider account rooms.

## Rider request actions and ride lifecycle

The following endpoints use the Ride ID returned by ride request. Rider actions require approved Rider status; only the assigned Rider may advance an accepted ride. All actions below except cancellation need no body and return the sanitized Ride object in `data`.

### `PATCH /rides/:rideId/accept`

Approved Rider, only if this ride was offered to them and they are online/available. No body. Returns 200 with the Ride object after acceptance; returns 409 when another Rider won, the offer was rejected, or this Rider is unavailable.

### `PATCH /rides/:rideId/reject`

Approved Rider, only for a currently offered searching ride. No body.

```json
{}
```

```json
{ "success": true, "message": "Ride request rejected." }
```

### `PATCH /rides/:rideId/arriving`

Assigned Rider only; current status must be `accepted`. No body. Returns the updated Ride with `status: "arriving"`.

### `PATCH /rides/:rideId/arrived`

Assigned Rider only; current status must be `arriving`. No body. Returns the updated Ride with `status: "arrived"`.

### `PATCH /rides/:rideId/start`

Assigned Rider only; current status must be `arrived`. No body. Returns the updated Ride with `status: "started"`.

### `PATCH /rides/:rideId/end`

Assigned Rider only; current status must be `started`. No body. Final fare and duration are calculated by the backend. `finalDistance` is the straight-line pickup-to-destination distance estimate; `finalDuration` is elapsed time since start. Cash remains `unpaid`; bKash becomes `pending` for manual handling.

### `PATCH /rides/:rideId/cancel`

Ride passenger or assigned Rider, subject to the cancellation states listed above. Body is optional; reason is trimmed and capped at 500 characters.

```json
{ "cancellationReason": "Passenger changed plans" }
```

```json
{
  "success": true,
  "data": {
    "_id": "665000000000000000000101",
    "passenger": "665000000000000000000001",
    "rider": null,
    "status": "cancelled",
    "cancelledAt": "2026-12-30T08:35:00.000Z",
    "cancellationReason": "Passenger changed plans"
  }
}
```

### Shared Ride response shape

Accept, arriving, arrived, start, end, and ride-detail success responses contain the Ride document. Example for a completed ride (Mongoose timestamps are included):

```json
{
  "success": true,
  "data": {
    "_id": "665000000000000000000101",
    "passenger": "665000000000000000000001",
    "rider": "665000000000000000000011",
    "pickupLocation": { "type": "Point", "coordinates": [90.3687, 23.8069] },
    "destinationLocation": { "type": "Point", "coordinates": [90.412, 23.7806] },
    "pickupAddress": "Pickup address",
    "destinationAddress": "Destination address",
    "estimatedDistance": 5.34,
    "estimatedDuration": 13,
    "estimatedFare": 157,
    "estimateType": "straight_line",
    "finalDistance": 5.34,
    "finalDuration": 15,
    "finalFare": 157,
    "status": "completed",
    "paymentMethod": "cash",
    "paymentStatus": "unpaid",
    "requestedAt": "2026-12-30T08:30:00.000Z",
    "acceptedAt": "2026-12-30T08:31:00.000Z",
    "arrivingAt": "2026-12-30T08:32:00.000Z",
    "arrivedAt": "2026-12-30T08:34:00.000Z",
    "startedAt": "2026-12-30T08:35:00.000Z",
    "completedAt": "2026-12-30T08:50:00.000Z",
    "cancelledAt": null,
    "cancellationReason": null,
    "ratings": [],
    "createdAt": "2026-12-30T08:30:00.000Z",
    "updatedAt": "2026-12-30T08:50:00.000Z"
  }
}
```

Fields irrelevant to a current state may be `null`. MongoDB ObjectId references are returned as JSON strings. Internal notification/rejection arrays are never returned.

## Ride and location reads

### `GET /rides/:rideId`

Ride passenger or assigned Rider only. No body. Returns the Shared Ride response above and adds `riderInformation` for the assigned Rider. Only approved Driver Information is returned, and only these four fields are selected: `fullName`, `profilePhoto`, `vehicleType`, `registrationNumber`. The existing `rider` field remains the Rider account ID. When no Rider is assigned or approved information is unavailable, `riderInformation` is `null`. Other accounts receive 404.

Example detail addition:

```json
{
  "rider": "665000000000000000000011",
  "riderInformation": {
    "fullName": "Rider Name",
    "profilePhoto": "https://example.test/photo.jpg",
    "vehicleType": "Bike",
    "registrationNumber": "DHAKA-METRO-1234"
  }
}
```

No NID/licence data, ciphertext, digests, or other Driver Information fields are included.

### `GET /rides/:rideId/location`

Ride passenger or assigned Rider only, and only while status is `accepted`, `arriving`, `arrived`, or `started`. No body. Returns the other participant's current Redis location; missing keys return 404 and Redis failure returns 503.

```json
{
  "success": true,
  "data": {
    "rideId": "665000000000000000000101",
    "role": "rider",
    "latitude": 23.8069,
    "longitude": 90.3687
  }
}
```

For the Rider caller, `role` is `user`; for the passenger caller, it is `rider`.

## Payment

### `GET /rides/:rideId/payment`

Ride participant only; no body.

```json
{
  "success": true,
  "data": {
    "rideId": "665000000000000000000101",
    "paymentMethod": "cash",
    "paymentStatus": "unpaid",
    "amount": 157
  }
}
```

Before completion, `amount` is `estimatedFare`; after completion it is `finalFare`.

### `PATCH /rides/:rideId/payment`

Assigned Rider only. This endpoint confirms cash payment after ride completion; it does not read a request body. It cannot mark bKash paid.

```json
{}
```

```json
{ "success": true, "data": { "rideId": "665000000000000000000101", "paymentStatus": "paid" } }
```

Cash remains unpaid until explicitly confirmed. bKash is set to pending after completion; no payment gateway or verified bKash confirmation endpoint is implemented.

## Rating

### `POST /rides/:rideId/rating`

Either participant of a completed ride, one rating per participant. Rating must be an integer 1–5; review is optional and max 1000 characters.

```json
{ "rating": 5, "review": "Smooth ride" }
```

```json
{
  "success": true,
  "data": [
    {
      "from": "665000000000000000000001",
      "to": "665000000000000000000011",
      "rating": 5,
      "review": "Smooth ride",
      "createdAt": "2026-12-30T08:55:00.000Z"
    }
  ]
}
```

### `GET /rides/:rideId/ratings`

Ride participant only and completed rides only. No body. Returns the same ratings array shape in `data`. Ratings are stored on the Ride; there is no global account rating aggregate in this MVP.

## Socket.IO live tracking and events

Connect to the backend origin (not the REST base path) using the same access JWT. The configured Socket.IO path is `/socket.io/`.

```js
import { io } from "socket.io-client";

const socket = io(API_ORIGIN, {
  path: "/socket.io/",
  auth: { token: accessToken },
  withCredentials: true
});
```

JWT authentication is checked during connection. Ride events are registered for User and Rider accounts. Each socket automatically joins its authenticated `ride:account:{userId}` room for targeted request/status events. To receive ride-room events, join a ride explicitly:

```js
socket.emit("ride:join", { rideId }, (result) => {
  if (!result.success) console.error(result.error);
});
// success ack: { "success": true, "data": { "rideId": "..." } }
```

Only the ride passenger or assigned Rider may join an active ride room. An account can publish only its own role: passenger uses `role: "user"` (including a Rider account acting as passenger); assigned provider uses `role: "rider"`.

Publish approximately every 3–5 seconds while the ride is active:

```js
socket.emit("ride:location:update", {
  rideId,
  role: "user",
  latitude: 23.8069,
  longitude: 90.3687
}, (result) => {
  if (!result.success) console.error(result.error);
});
```

Success acknowledgement and `ride:location:changed` event payload:

```json
{
  "success": true,
  "data": {
    "rideId": "665000000000000000000101",
    "role": "user",
    "latitude": 23.8069,
    "longitude": 90.3687
  }
}
```

The broadcast event payload is the inner object without the `success`/`data` wrapper. The update is stored in Redis under `ride:location:{rideId}:user` or `ride:location:{rideId}:rider`, as a hash with only `latitude` and `longitude`; a valid update replaces the fields and refreshes TTL to 10800 seconds (3 hours). There is no GPS history in MongoDB. Updates and room joins are rejected after completion or cancellation. Redis keys are left to expire.

Other Ride Sharing events:

| Event | Recipient | Payload example |
| --- | --- | --- |
| `ride:status:changed` | Ride room and both participant account rooms | `{ "rideId": "665000000000000000000101", "status": "arrived", "updatedAt": "2026-12-30T08:34:00.000Z" }` |
| `ride:request:new` | Eligible nearby Rider account rooms | `{ "rideId": "...", "pickupLocation": { "latitude": 23.8069, "longitude": 90.3687 }, "destinationLocation": { "latitude": 23.7806, "longitude": 90.412 }, "pickupAddress": "Pickup address", "destinationAddress": "Destination address", "estimatedDistance": 5.34, "estimatedDuration": 13, "estimatedFare": 157, "estimateType": "straight_line", "requestedAt": "2026-12-30T08:30:00.000Z" }` |
| `ride:request:accepted` | Passenger account room | `{ "rideId": "...", "riderId": "665000000000000000000011", "status": "accepted" }` |
| `ride:request:unavailable` | Other Riders notified about a ride after someone accepts | `{ "rideId": "...", "status": "accepted", "riderId": "665000000000000000000011" }` |
| `ride:payment:updated` | Both participant account rooms | `{ "rideId": "...", "paymentMethod": "cash", "paymentStatus": "paid" }` |
| `ride:location:error` | Publishing socket | `{ "code": "RIDE_INACTIVE", "message": "Ride location updates are closed." }` |

`ride:join` and `ride:location:update` support acknowledgement callbacks. Errors are acknowledged as `{ "success": false, "error": { "code": "...", "message": "..." } }` and also emitted as `ride:location:error`.

## Environment configuration

| Variable | Required/use | Default |
| --- | --- | --- |
| `BASE_URL` | API prefix; route is `${BASE_URL}/rides/...` | Project configuration (example `/api/v1`) |
| `JWT_ACCESS_SECRET` | Existing HTTP and Socket.IO JWT verification | Required by authentication |
| `REDIS_URL` | Redis connection URL for live ride locations | No Redis client connection if unset; live location returns unavailable |
| `RIDE_BASE_FARE` | Fare base amount | `50` |
| `RIDE_FARE_PER_KM` | Fare amount per estimated km | `20` |
| `RIDE_AVG_SPEED_KMH` | Estimated duration speed | `25` |

`PORT` and MongoDB connection configuration remain the existing application settings. `.env.example` includes the Ride Sharing variables. `REDIS_URL` should be set in deployment for live location functionality.
