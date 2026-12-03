<template>
  <div class="flex flex-col gap-4">
    <div>
      <h3 class="font-medium">Two-factor authentication</h3>
      <p class="text-sm text-muted">
        {{
          enabled
            ? "Enabled - an authenticator app is required at login."
            : "Add an extra step to login with an authenticator app."
        }}
      </p>
    </div>

    <div>
      <UButton
        v-if="!enabled"
        label="Enable"
        color="primary"
        :loading="loading"
        @click="showSetupModal = true"
      />
      <UButton
        v-else
        label="Disable"
        color="error"
        variant="soft"
        :loading="loading"
        @click="openDisable"
      />
    </div>

    <!-- Walks through setup -> scan QR -> confirm code -> show recovery codes -->
    <TwoFactSetupModal
      v-model:open="showSetupModal"
      :has-password="hasPassword"
      @enabled="enabled = true"
    />

    <!-- Turning 2FA off needs the password and a current code, not just a logged-in session -->
    <UModal
      v-model:open="showDisableModal"
      title="Disable two-factor authentication"
      :ui="{ content: 'max-w-md' }"
    >
      <template #body>
        <UForm
          :schema="disableSchema"
          :state="disableForm"
          class="space-y-3"
          @submit="disable"
        >
          <p class="text-sm">
            Confirm it is you to turn off two-factor authentication.
          </p>
          <FormFieldString
            v-if="hasPassword"
            name="password"
            label="Password"
            type="password"
            v-model="disableForm.password"
            required
          />
          <FormFieldString
            name="code"
            label="Authenticator or recovery code"
            v-model="disableForm.code"
            required
          />
          <p v-if="disableError" class="text-sm text-error">
            {{ disableError }}
          </p>
          <div class="flex gap-2 pt-2">
            <UButton
              type="submit"
              label="Disable two-factor authentication"
              color="error"
              :loading="loading"
            />
            <UButton
              label="Cancel"
              color="neutral"
              variant="ghost"
              :disabled="loading"
              @click="showDisableModal = false"
            />
          </div>
        </UForm>
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import * as z from "zod";

// Reflects the account's current 2FA state.
const enabled = ref(false);
const hasPassword = ref(false);
const loading = ref(false);
const showSetupModal = ref(false);
const showDisableModal = ref(false);
const disableError = ref("");
const disableForm = reactive({ password: "", code: "" });

const disableSchema = z
  .object({
    password: z.string(),
    code: z.string().trim().min(1, "Enter a code"),
  })
  .superRefine((data, ctx) => {
    if (hasPassword.value && !data.password)
      ctx.addIssue({
        code: "custom",
        path: ["password"],
        message: "Password is required",
      });
  });

const { data: profile } = await useFetch("/api/auth/profile");
if (profile.value) {
  const p = profile.value as { totpEnabled?: boolean; hasPassword?: boolean };
  enabled.value = p.totpEnabled ?? false;
  hasPassword.value = p.hasPassword ?? false;
}

function openDisable() {
  disableForm.password = "";
  disableForm.code = "";
  disableError.value = "";
  showDisableModal.value = true;
}

async function disable() {
  loading.value = true;
  disableError.value = "";
  try {
    await $fetch("/api/auth/totp/disable", {
      method: "POST",
      body: {
        password: disableForm.password || undefined,
        code: disableForm.code.trim(),
      },
    });
    enabled.value = false;
    showDisableModal.value = false;
  } catch (err: any) {
    disableError.value =
      err?.statusMessage ??
      err?.data?.statusMessage ??
      "Could not disable two-factor authentication.";
  } finally {
    loading.value = false;
  }
}
</script>
