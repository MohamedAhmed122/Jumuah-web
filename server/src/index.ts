import { createApp } from "./app.js";
import { connectDb } from "./config/db.js";
import { env } from "./config/env.js";
import { startAnnouncementMaintenance } from "./services/announcementMaintenance.js";
import { startNotificationScheduler } from "./services/notificationScheduler.js";
import { upgradeBusinessCategories } from "./services/businessMaintenance.js";

await connectDb();
await startAnnouncementMaintenance();
// Creates the fixed Food categories and links places that have none yet (idempotent).
await upgradeBusinessCategories();
startNotificationScheduler();

createApp().listen(env.port, () => {
  console.log(`jumuah-api listening on http://localhost:${env.port}`);
});
