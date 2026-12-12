-- One phone can receive notifications for several of its owner's logins (a parent with children in two
-- schools has one parent account per school, switched inside the app). A device token was unique on its own;
-- it is now unique per (token, user). Registering without `shared` still moves the token to the signed-in
-- user only (scoms-app-backend pushNotifications/service.js), as before.
DROP INDEX IF EXISTS "DeviceToken_token_key";
CREATE UNIQUE INDEX IF NOT EXISTS "DeviceToken_token_userId_key" ON "DeviceToken"("token", "userId");
CREATE INDEX IF NOT EXISTS "DeviceToken_token_idx" ON "DeviceToken"("token");
