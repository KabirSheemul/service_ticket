import { z } from "zod";

export const loginBodySchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

export const changePasswordBodySchema = z.object({
  oldPassword: z.string().min(1),
  newPassword: z.string().min(1),
});

export type LoginBody = z.infer<typeof loginBodySchema>;
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;

export type SessionUser = {
  id: string;
  username: string;
  fullName: string;
  role: string;
};

export type SessionShop = {
  id: string;
  name: string;
};

export type SessionPayload = {
  user: SessionUser;
  shop: SessionShop;
  permissions: string[];
};