<template>
  <UCard
    title="Game Settings"
    variant="foyer"
    :ui="{
      root: 'flex h-full flex-col',
      header: 'border-b-2 border-border-accented',
      body: 'flex flex-1 flex-col gap-2',
      footer: 'flex flex-col mx-auto',
    }"
  >
    <UForm
      id="foyer-settings-form"
      class="flex flex-col gap-4"
      :state="settingsDraft"
      :schema="settingsSchema"
      :disabled="!props.isGameOwner"
      @submit="submit"
    >
      <FormFieldNumber
        v-model="settingsDraft.nPlayers"
        label="Number of Players"
        name="nPlayers"
        :min="limits.nPlayers.min"
        :max="limits.nPlayers.max"
        slider
        required
      />

      <FormFieldNumber
        v-model="settingsDraft.nRounds"
        label="Number of rounds"
        name="nRounds"
        :min="limits.nRounds.min"
        :max="limits.nRounds.max"
        required
      />

      <FormFieldNumber
        v-model="settingsDraft.seedCapital"
        label="Starting capital"
        name="seedCapital"
        :min="limits.seedCapital.min"
        :max="limits.seedCapital.max"
        :step="1_000"
        required
      />

      <FormFieldNumber
        v-model="settingsDraft.minutesPerRound"
        label="Minutes per round"
        name="minutesPerRound"
        :min="limits.minutesPerRound.min"
        :max="limits.minutesPerRound.max"
        :step="1"
        required
      />
    </UForm>
    <template #footer>
      <UButton
        label="Save"
        type="submit"
        form="foyer-settings-form"
        variant="foyer"
        size="xl"
        :disabled="!hasChanges"
      />
    </template>
  </UCard>
</template>

<script setup lang="ts">
import type { FormSubmitEvent } from "@nuxt/ui";
import * as z from "zod";

// This is being used throughout the file, change if needed
const limits = {
  nPlayers: { min: 2, max: 5 },
  nRounds: { min: 1, max: 34 },
  seedCapital: { min: 100_000, max: 100_000_000 },
  minutesPerRound: { min: 1, max: 60 },
};

const toast = useToast();

const props = defineProps<{
  gameCode: string;
  isGameOwner: boolean;
}>();

const settingsModel = defineModel<Game>({
  required: true,
});

// Save Button Section Start
type EditableSettings = Pick<
  Game,
  "nPlayers" | "nRounds" | "seedCapital" | "minutesPerRound"
>;

function getEditableSettings(game: Game): EditableSettings {
  return {
    nPlayers: game.nPlayers,
    nRounds: game.nRounds,
    seedCapital: game.seedCapital,
    minutesPerRound: game.minutesPerRound,
  };
}

const settingsDraft = ref(getEditableSettings(settingsModel.value));
const savedSettings = ref(getEditableSettings(settingsModel.value));

watch(settingsModel, (game) => {
  const saved = getEditableSettings(game);
  savedSettings.value = saved;
  settingsDraft.value = { ...saved };
});

const hasChanges = computed(() => {
  return (
    settingsDraft.value.nPlayers !== savedSettings.value.nPlayers ||
    settingsDraft.value.nRounds !== savedSettings.value.nRounds ||
    settingsDraft.value.seedCapital !== savedSettings.value.seedCapital ||
    settingsDraft.value.minutesPerRound !== savedSettings.value.minutesPerRound
  );
});

async function submit(event: FormSubmitEvent<z.infer<typeof settingsSchema>>) {
  try {
    const updated = await $fetch<Game>(`/api/foyer/${props.gameCode}/update`, {
      method: "PATCH",
      body: event.data,
    });

    settingsModel.value = updated;
    savedSettings.value = getEditableSettings(updated);
    settingsDraft.value = getEditableSettings(updated);
  } catch (error) {
    toast.add({
      title: "Could not save settings",
      description: getApiErrorMessage(error, "Failed to save game settings."),
      color: "error",
    });
  }
}
// Save Button Section End

const settingsSchema = z.object({
  nPlayers: z
    .number({ error: "Enter a valid number" })
    .int("Must be a whole number")
    .min(limits.nPlayers.min, "Choose a value from 2 to 5")
    .max(limits.nPlayers.max, "Choose a value from 2 to 5"),

  nRounds: z
    .number({ error: "Enter a valid number" })
    .int("Must be a whole number")
    .min(limits.nRounds.min, "Choose a value from 1 to 34")
    .max(limits.nRounds.max, "Choose a value from 1 to 34"),

  seedCapital: z
    .number({ error: "Enter a valid number" })
    .int("Must be a whole number")
    .min(limits.seedCapital.min, "Choose a value from 100.000 to 100.000.000")
    .max(limits.seedCapital.max, "Choose a value from 100.000 to 100.000.000"),

  minutesPerRound: z
    .number({ error: "Enter a valid number" })
    .int("Must be a whole number")
    .min(limits.minutesPerRound.min, "Choose a value from 1 to 60")
    .max(limits.minutesPerRound.max, "Choose a value from 1 to 60"),
});
</script>
