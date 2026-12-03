<script setup lang="ts">
// @ts-ignore -- Zod is installed in web-dev
import * as z from "zod";
import type { FormSubmitEvent, AuthFormField } from "@nuxt/ui";

const toast = useToast();

const fields: AuthFormField[] = [
  {
    name: "name",
    type: "text",
    label: "Username",
    placeholder: "Enter your username",
    required: true,
  },
  {
    name: "email",
    type: "email",
    label: "Email",
    placeholder: "Enter your email",
    required: true,
  },
  {
    name: "password",
    type: "password",
    label: "Password",
    placeholder: "Enter your password",
    required: true,
  },
  {
    name: "confirmPassword",
    type: "password",
    label: "Confirm password",
    placeholder: "Re-enter your password",
    required: true,
  },
];

// OAuth providers for social login
const providers = [
  {
    icon: "i-myOwn-github",
    onClick: () => {
      window.location.href = "/api/auth/oauth/login?provider=github";
    },
  },
];

const schema = z
  .object({
    name: z.string("Name is required").trim().min(4, "Name must be at leat 4 charachters")
      .max(39, "Name must be at most 39 characters")
      .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, _ and - only"),
    email: z.string().trim().min(1, "Email is required").email("Invalid email"),
    password: z
      .string("Password is required")
      .min(8, "Must be at least 8 characters"),
    confirmPassword: z.string("Please confirm your password"),
  })
  .superRefine((data, ctx) => {
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "Passwords do not match",
      });
    }
  });

type Schema = z.output<typeof schema>;

const loading = ref(false);

async function onSubmit(payload: FormSubmitEvent<Schema>) {
  loading.value = true;

  try {
    // confirmPassword is only for client-side validation, so it is not sent
    const { name, email, password } = payload.data;
    await $fetch("/api/auth/register", {
      method: "POST",
      body: { name, email, password },
    });
    toast.add({
      title: "Registration successful",
      color: "success"
    });
    await navigateTo("/login");
  } catch (err) {
    const message =
      (err as { data?: { message?: string } }).data?.message ??
      "Registration failed";

    toast.add({ title: "Registration failed", description: message });
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col items-center justify-center gap-4 p-4">
    <UPageCard>
      <UAuthForm
        :schema="schema"
        :fields="fields"
        :providers="providers"
        :loading="loading"
        title="Sign Up"
        icon="i-myOwn-user"
        @submit="onSubmit"
        :ui="{
          leadingIcon: 'text-text',
        }"
      >
        <template #description>
          <p>Enter your credentials to create your account.</p>
          <p class="mt-2 text-sm text-muted">
            By creating an account, you agree to the
            <ULink to="/terms" class="text-primary">Terms of Service</ULink>
            and acknowledge the
            <ULink to="/privacy" class="text-primary">Privacy Policy</ULink>.
          </p>
        </template>
      </UAuthForm>
    </UPageCard>
  </div>
</template>
