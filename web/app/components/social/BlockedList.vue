<script setup lang="ts">
//
import type { BlockedUser } from "#shared/types/friends";
const toast = useToast();

// Fetch blocked users from the API
const { data, error, refresh } = useFetch<BlockedUser[]>("/api/blocks", {
  method: "GET",
  key: "blocked-list",
});

// Compute the list of blocked users, defaulting to an empty array if no data is available
const blockedUsers = computed(() => data.value ?? []);

// function to unblock a user
const unblockUser = async (userId: string) => {
  try {
    await $fetch(`/api/blocks/unblock`, {
      method: "POST",
      body: { id: userId },
    });
    await refresh();
  } catch (err: any) {
    toast.add({
      title: "Unblock failed",
      description: err.message ?? "An unexpected error occurred",
      color: "error",
    });
  }
};
</script>

<template>
  <UCard
    :ui="{
      root: 'w-full h-full text-text',
      body: 'text-center items-start',
    }"
    variant="subtle"
  >
    <CustomUserList :list="blockedUsers">
      <template #trailing="{ user }">
        <UButton @click="unblockUser(user.id)">Unblock</UButton>
      </template>
    </CustomUserList>
    <p v-if="!blockedUsers.length">No blocked users yet.</p>
  </UCard>
</template>
