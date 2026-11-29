<template>
  <UCard
    title="Invite to Foyer"
    variant="foyer"
    :ui="{
      root: 'flex h-full flex-col text-center',
      body: 'flex flex-1 min-h-0 flex-col gap-2',
      header: 'border-b-2 border-border-accented',
      footer: 'border-t-2 border-border-accented',
    }"
  >
    <div
      v-if="!friends.length"
      class="flex h-full w-full flex-col items-center justify-center gap-2"
    >
      <UIcon name="i-lucide-ghost" class="size-20" />
      <p class="text-sm">No friends to invite :(</p>
    </div>

    <CustomUserList v-else :list="friends">
      <template #trailing="{ user }">
        <UButton
          :loading="sendingTo === user.id"
          label="Invite"
          @click="sendInvite(user.id)"
        />
      </template>
    </CustomUserList>

    <template #footer>
      <p class="font-bold mb-2">Foyer Code</p>
      <CustomCopyField :text="props.gameCode" label="Code" />
    </template>
  </UCard>
</template>

<script setup lang="ts">
import type { FriendEntry } from "#shared/types/friends";
import type { Player } from "#shared/types/game";

const toast = useToast();

const props = defineProps<{
  gameCode: string;
  players: Player[];
}>();

const sendingTo = ref<string | null>(null);

// FETCH FRIENDS LIST
const { data } = useFetch<FriendEntry[]>("/api/friends", {
  key: "friends-list",
  default: () => [],
});

const acceptedFriends = computed(() =>
  (data.value ?? []).filter((friend) => friend.friendship === "friends"),
);

const foyerPlayerIds = computed(
  () => new Set(props.players.map((player) => String(player.user.id))),
);

// Friends list
const friends = computed(() =>
  acceptedFriends.value.filter(
    (friend) => !foyerPlayerIds.value.has(String(friend.id)),
  ),
);

async function sendInvite(friendId: string) {
  sendingTo.value = friendId;

  try {
    await $fetch("/api/game/invite", {
      method: "POST",
      body: {
        friendId,
        gameCode: props.gameCode,
      },
    });

    toast.add({
      title: "Invite sent",
      description: `Foyer code ${props.gameCode} was sent in chat`,
      color: "success",
    });
  } catch (error) {
    toast.add({
      title: "Could not send invite",
      description: getApiErrorMessage(error, "Failed to send foyer invite."),
      color: "error",
    });
  } finally {
    sendingTo.value = null;
  }
}
</script>
