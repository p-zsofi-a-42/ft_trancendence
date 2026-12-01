<template>
  <UModal
    v-model:open="open"
    title="Set up two-factor authentication"
    :ui="{
      content: 'max-w-md',
      header: 'justify-center text-center',
    }"
  >
    <template #body>
      <UStepper
        ref="stepper"
        v-model="step"
        :items="steps"
        disabled
        :ui="{ separator: 'bg-border-accented' }"
        class="mx-auto w-full max-w-sm"
      />

      <!-- Step 0 for accounts with a password: confirm it before a new secret is created -->
      <form
        v-if="awaitingPassword"
        class="flex flex-col items-center gap-4 py-4 text-center"
        @submit.prevent="startSetup"
      >
        <UFormField
          label="Confirm your password"
          class="w-full max-w-xs text-center"
          :ui="{ labelWrapper: 'justify-center', label: 'w-full text-center' }"
        >
          <UInput v-model="password" type="password" autocomplete="current-password" class="w-full text-center" />
        </UFormField>
        <p v-if="setupError" class="font-system-reply text-sm text-error">{{ setupError }}</p>
        <UButton type="submit" label="Continue" :loading="startingSetup" :disabled="!password" />
      </form>

      <!-- Step 1: scan QR / copy secret -->
      <div v-else-if="step === 0" class="flex flex-col items-center gap-4 py-4 text-center">
        <p class="text-sm text-muted">
          Scan this QR code with your authenticator app, or enter the secret manually.
        </p>
        <p v-if="setupError" class="font-system-reply text-sm text-error">{{ setupError }}</p>
        <img v-if="qrDataUrl" :src="qrDataUrl" alt="TOTP QR code" class="h-48 w-48" />
        <UFormField
          label="Secret (manual entry)"
          class="w-full max-w-xs text-center"
          :ui="{ labelWrapper: 'justify-center', label: 'w-full text-center' }"
        >
          <UInput :model-value="secret" readonly class="w-full text-center" />
        </UFormField>
        <UButton label="Continue" :disabled="!secret" @click="step = 1" />
      </div>

      <!-- Step 2: confirm the first code -->
      <div v-else-if="step === 1" class="flex flex-col items-center gap-4 py-4 text-center">
        <UFormField
          label="Enter the 6-digit code from your app"
          class="w-full max-w-xs text-center"
          :ui="{ labelWrapper: 'justify-center', label: 'w-full text-center' }"
        >
          <UInput v-model="code" placeholder="123456" maxlength="6" class="w-full text-center" />
        </UFormField>
        <p v-if="confirmError" class="font-system-reply text-sm text-error">{{ confirmError }}</p>
        <div class="flex justify-center gap-2">
          <UButton label="Back" variant="soft" @click="step = 0" />
          <UButton label="Confirm" :loading="confirming" @click="confirm" />
        </div>
      </div>

      <!-- Step 3: show recovery codes once -->
      <div v-else class="flex flex-col items-center gap-4 py-4 text-center">
        <p class="text-sm text-muted">
          Save these recovery codes somewhere safe. Each one can be used once if you lose
          access to your authenticator app.
		</p>
        <p class="text-sm text-error">
		  They will not be shown again.
        </p>
        <ul class="grid w-full max-w-xs grid-cols-2 gap-2 font-system-reply text-sm">
          <li v-for="rc in recoveryCodes" :key="rc" class="rounded bg-elevated px-2 py-1">{{ rc }}</li>
        </ul>
        <UButton label="Done" @click="finish" />
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import QRCode from 'qrcode'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{ hasPassword?: boolean }>()
const emit = defineEmits<{ enabled: [] }>()

const steps = [
  { title: 'Scan QR code' },
  { title: 'Confirm code' },
  { title: 'Save recovery codes' },
]

const step = ref(0)
const secret = ref('')
const qrDataUrl = ref('')
const code = ref('')
const confirming = ref(false)
const confirmError = ref('')
const recoveryCodes = ref<string[]>([])
const password = ref('')
const awaitingPassword = ref(false)
const startingSetup = ref(false)
const setupError = ref('')

// Each time the modal opens, start a fresh setup (new secret) and reset wizard state.
// Accounts with a password confirm it first.
watch(open, async (isOpen) => {
  if (!isOpen) return
  step.value = 0
  code.value = ''
  password.value = ''
  confirmError.value = ''
  setupError.value = ''
  recoveryCodes.value = []
  secret.value = ''
  qrDataUrl.value = ''
  awaitingPassword.value = !!props.hasPassword
  if (!awaitingPassword.value)
    await startSetup()
})

async function startSetup() {
  startingSetup.value = true
  setupError.value = ''
  try {
    const { secret: newSecret, otpauthUrl } = await $fetch<{ secret: string; otpauthUrl: string }>(
      '/api/auth/totp/setup',
      { method: 'POST', body: { password: password.value || undefined } },
    )
    secret.value = newSecret
    qrDataUrl.value = await QRCode.toDataURL(otpauthUrl)
    awaitingPassword.value = false
  } catch (err: any) {
    setupError.value = err?.statusMessage ?? err?.data?.statusMessage ?? 'Could not start the setup, please try again.'
  } finally {
    startingSetup.value = false
  }
}

async function confirm() {
  confirming.value = true
  confirmError.value = ''
  try {
    const { recoveryCodes: codes } = await $fetch<{ recoveryCodes: string[] }>(
      '/api/auth/totp/enable',
      { method: 'POST', body: { code: code.value } },
    )
    recoveryCodes.value = codes
    step.value = 2
  } catch (err: any) {
    confirmError.value = err.statusMessage ?? 'Invalid code, please try again.'
  } finally {
    confirming.value = false
  }
}

function finish() {
  emit('enabled')
  open.value = false
}
</script>
