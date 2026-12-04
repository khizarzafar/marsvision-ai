// Starts the export service. Settings come from environment variables (.env, see .env.example).
import { createApp } from "./app.js";

const port = Number(process.env.PORT ?? 4000);
const app = createApp({
  jwtSecret: process.env.JWT_SECRET,
  apiUrl: process.env.API_URL ?? "http://127.0.0.1:8000",
  frontendOrigin: process.env.FRONTEND_ORIGIN ?? "http://localhost:3000",
});

app.listen(port, () => console.log(`MarsVision AI export service on http://localhost:${port}`));
