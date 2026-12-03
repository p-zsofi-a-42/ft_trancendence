<template>
  <div class="flex flex-col items-center justify-center gap-4 p-4">
    <p>Joining foyer...</p>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ middleware: "auth" });

const toast = useToast();
const code = String(useRoute().params.code);

async function join() {
  if (!FOYER_CODE_PATTERN.test(code)) {
    toast.add({
      title: "Could not join foyer",
      description: "This invite code is not valid.",
      color: "error",
    });
    return navigateTo("/play");
  }

  try {
    await $fetch("/api/company/create", {
      method: "POST",
      body: { name: "", gameCode: code },
    });
    toast.add({
      title: "Success",
      description: "You joined the foyer.",
      color: "success",
    });
  } catch (error) {
    // The foyer page redirects to the game or results if it is no longer in the lobby
    if (getApiErrorMessage(error, "") !== "already joined") {
      toast.add({
        title: "Could not join foyer",
        description: getApiErrorMessage(error, "Could not join this foyer."),
        color: "error",
      });
      return navigateTo("/play");
    }
  }

  return navigateTo(`/foyer/${code}`);
}

await join();
</script>
