import type {
  LoginInput,
  RegisterInput,
  SessionResponse,
  CurrentUserResponse,
  QuarryApi,
} from "../../contracts/quarryApi";

import { requestJson, requestPrivateJson } from "./transport";

export const httpAuthApi: Pick<
  QuarryApi,
  | "login"
  | "register"
  | "currentUser"
  | "logout"
> = {
  login: (input: LoginInput) =>
    requestPrivateJson<SessionResponse>(
      "POST",
      "/api/v1/auth/login",
      input,
    ),
  register: (input: RegisterInput) =>
    requestPrivateJson<SessionResponse>(
      "POST",
      "/api/v1/auth/register",
      input,
    ),
  currentUser: () =>
    requestJson<CurrentUserResponse>(
      "/api/v1/auth/me",
      undefined,
      undefined,
      false,
    ),
  logout: () =>
    requestJson<void>(
      "/api/v1/auth/logout",
      { method: "POST" },
      undefined,
      false,
    ),
};
