import { z } from 'zod';
import { normalizeProfileLink, PROFILE_LINK_OPTIONS } from '@/lib/profile-links';
import { LIMITES } from '@/lib/limits';
import { contemLink } from '@/lib/sem-links';

export const SignupFormSchema = z.object({
  name: z
    .string()
    .min(2, { message: 'Name must be at least 2 characters long.' })
    .max(LIMITES.usuarioNome, { message: 'Name is too long.' })
    .trim()
    .refine((name) => !contemLink(name), { message: 'Name cannot contain links.' }),
  email: z.string().email({ message: 'Please enter a valid email.' }).trim().transform(email => email.toLowerCase()),
  password: z
    .string()
    .min(8, { message: 'Be at least 8 characters long' })
    .max(LIMITES.senhaMax, { message: `Use at most ${LIMITES.senhaMax} characters.` })
    .trim(),
});

export const LoginFormSchema = z.object({
  email: z.string().email({ message: 'Please enter a valid email.' }).transform(email => email.toLowerCase()),
  password: z.string().min(1, { message: 'Password field must not be empty.' }),
});

export type FormState =
  | {
      errors?: {
        name?: string[];
        email?: string[];
        password?: string[];
      };
      message?: string;
      data?: {
         name?: string; email?: string;
      };
    }
  | undefined;

export type SessionPayload = {
  sessionId: number;
  userId: string | number;
  expiresAt: Date;
};

export const linkSchema = z.object({
  nr_redesocial: z.number().int().min(0).max(PROFILE_LINK_OPTIONS.length - 1),
  link: z.string().min(1).max(LIMITES.url),
  titulo: z.string().min(1).max(LIMITES.linkTitulo)
}).superRefine((data, ctx) => {
  if (contemLink(data.titulo)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['titulo'],
      message: 'O título não pode ter links. Coloque o endereço no campo do link.',
    })
  }

  const normalizedLink = normalizeProfileLink(data.link, data.nr_redesocial)

  if (!normalizedLink.ok) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['link'],
      message: normalizedLink.error,
    })
  }
}).transform((data) => {
  const normalizedLink = normalizeProfileLink(data.link, data.nr_redesocial)

  if (!normalizedLink.ok) {
    return data
  }

  return {
    ...data,
    titulo: data.titulo.trim(),
    link: normalizedLink.value,
  }
})
