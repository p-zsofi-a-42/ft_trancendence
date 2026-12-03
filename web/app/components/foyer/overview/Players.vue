<template>
  <UCard
    title="Players"
    variant="foyer"
    :ui="{
      body: 'text-center',
      header: 'border-b-2 border-border-accented',
    }"
  >
    <CustomUserList
      :list="playerUsers"
      :capacity="nPlayers"
      :owner-id="ownerId"
      :can-kick="isGameOwner"
      @kick="emit('kick', $event.companyId)"
    />
  </UCard>
</template>

<script setup lang="ts">
import type { Player } from "#shared/types/game";
import { computed } from "vue";

const props = defineProps<{
  players: Player[];
  nPlayers: number;
  ownerId: string | number;
  isGameOwner: boolean;
}>();

const playerUsers = computed(() =>
  props.players.map((player) => ({
    ...player.user,
    id: String(player.user.id),
    companyId: player.id,
  })),
);

const emit = defineEmits<{
  kick: [companyId: number];
}>();
</script>
