import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: window.location.origin,
  plugins: [
    inferAdditionalFields({
      user: {
        role: {
          type: "string",
          required: false,
          defaultValue: "employee",
          input: true,
        },
      },
    }),
  ],
});

export const ROLES = ["employee", "hr", "admin"] as const;
export type Role = (typeof ROLES)[number];

export function homeForRole(role: string | null | undefined): string {
  return role === "admin" ? "/" : "/chat";
}
