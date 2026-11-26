import { betterAuth } from "better-auth";
import { config } from "./config";
import { db } from "./db";

export const auth = betterAuth({
  database: db,
  secret: config.authSecret,
  baseURL: config.authUrl,
  basePath: "/api/auth",
  trustedOrigins: [config.authUrl, "http://localhost", "http://127.0.0.1"],
  emailAndPassword: {
    enabled: true,
    disableSignUp: !config.allowSignup,
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "employee",
        input: false,
      },
    },
  },
  advanced: {
    useSecureCookies: config.cookieSecure,
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          return { data: { ...user, role: "employee" } };
        },
      },
    },
  },
});
