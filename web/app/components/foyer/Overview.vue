<template>
  <USplitter
    :items="overviewItems"
    disabled
    :ui="{
      root: 'w-full min-h-0 py-4',
      panel: 'h-full min-h-0',
    }"
  >
    <template #settings>
      <FoyerOverviewSettings
        :game-code="props.gameCode"
        :is-game-owner="props.isGameOwner"
        v-model="settingsModel"
      />
    </template>

    <template #players>
      <FoyerOverviewPlayers
        :players="props.players"
        :n-players="settingsModel.nPlayers"
        :owner-id="props.ownerId"
        :is-game-owner="props.isGameOwner"
        @kick="kickPlayer"
      />
    </template>

    <template #invite>
      <FoyerOverviewInvite
        :game-code="props.gameCode"
        :players="props.players"
      />
    </template>
  </USplitter>
</template>

<script setup lang="ts">
import type { SplitterItem } from "@nuxt/ui";
import type { Game, Player } from "#shared/types/game";

const toast = useToast();

const props = defineProps<{
  gameCode: string;
  ownerId: string | number;
  isGameOwner: boolean;
  players: Player[];
}>();

const settingsModel = defineModel<Game>({
  required: true,
});

async function kickPlayer(companyId: number) {
  try {
    await $fetch("/api/company/kick", {
      method: "POST",
      body: {
        gameCode: props.gameCode,
        companyId,
      },
    });

    toast.add({
      title: "Success",
      description: "Player has been successfully kicked.",
      color: "success",
    });
  } catch (error) {
    toast.add({
      title: "Could not kick player",
      description: getApiErrorMessage(error, "Failed to kick player."),
      color: "error",
    });
  }
}

const overviewItems: SplitterItem[] = [
  {
    slot: "settings",
    minSize: 20,
    defaultSize: 100 / 3,
  },
  {
    slot: "players",
    minSize: 20,
    defaultSize: 100 / 3,
  },
  {
    slot: "invite",
    minSize: 20,
    defaultSize: 100 / 3,
  },
];
</script>
