<template>
  <UContainer class="flex flex-col h-9/10 w-3/4 min-w-dvh">
    <UStepper
      ref="stepper"
      v-model="activeStep"
      :disabled="true"
      :items="stepper_items"
      :ui="{
        root: 'w-full flex-1 min-h-0 bg-bg rounded-2xl p-6',
        icon: 'bg-text',
        separator: 'bg-border-accented',
        content: 'w-full flex-1 min-h-0',
      }"
    >
      <template #content="{ item }">
        <div class="flex h-full flex-col">
          <div class="min-h-0 flex-1">
            <FoyerOverview
              v-if="item?.value === 'foyer-setup' && settings"
              v-model="settings"
              :game-code="gameCode"
              :owner-id="settings.creatorId"
              :is-game-owner="isGameOwner"
              :players="players"
              @continue="stepper?.next()"
            />

            <FoyerCompany
              v-else-if="item?.value === 'company-setup' && settings"
              v-model="companies"
              :owner-id="settings.creatorId"
              :user-id="user?.id"
              :is-game-owner="isGameOwner"
              :players="players"
              :capacity="settings.nPlayers"
              :ready-count="readyCount"
              @save="saveCompanyConfig"
            />
            <UCard
              v-else-if="item?.value === 'game-start'"
              variant="outline"
              title="Game starts in"
              :ui="{
                root: 'h-full w-full items-center justify-center',
                title: 'text-2xl',
                body: 'text-4xl text-center',
              }"
            >
              3
            </UCard>
          </div>

          <FoyerNavigation
            :has-next="stepper?.hasNext ?? false"
            :has-prev="stepper?.hasPrev ?? false"
            :primary-label="primaryButtonLabel"
            :primary-disabled="primaryButtonDisabled"
            @leave="leaveFoyer"
            @back="stepper?.prev()"
            @primary="handlePrimaryAction"
          />
        </div>
      </template>
    </UStepper>
  </UContainer>
</template>

<script setup lang="ts">
import { ref, computed } from "vue";
import type { StepperItem } from "@nuxt/ui";
import type { Company, CompanyConfig, Game, Player } from "#shared/types/game";
import { COMPANY_COLOR_HEX } from "#shared/types/game";
import { useFoyerWebSocket } from "~/composables/useFoyerWebSocket";

definePageMeta({ middleware: "auth" });

const route = useRoute();
const { user } = useUserSession();
const gameCode = String(route.params.code);
const toast = useToast();
const players = ref<Player[]>([]);
const settings = ref<Game>();

const stepper = useTemplateRef("stepper");
const activeStep = ref("foyer-setup");
const stepper_items: StepperItem[] = [
  {
    title: "Foyer Setup",
    value: "foyer-setup",
    icon: "i-myOwn-users",
  },
  {
    title: "Company Setup",
    value: "company-setup",
    icon: "i-myOwn-building-complex",
  },
  {
    title: "Game Start",
    value: "game-start",
    icon: "i-myOwn-gamepad-2",
  },
];

// Forwards the session cookie during SSR (a bare $fetch would not, causing a 401 on reload)
const requestFetch = useRequestFetch();

try {
  const game = await requestFetch<Game>(`/api/game/${gameCode}`, {
    method: "GET",
  });

  settings.value = game;

  if (game.status === "ongoing") navigateTo(`/game/${gameCode}`);
  else if (game.status === "done") navigateTo(`/results/${gameCode}`);

  players.value = await requestFetch<Player[]>(
    `/api/game/${gameCode}/players`,
    {
      method: "GET",
    },
  );
} catch (error) {
  toast.add({
    title: "Failure",
    description: getApiErrorMessage(error, "Could not load the foyer."),
    color: "error",
  });
  navigateTo("/play");
}

const isGameOwner = computed(
  () =>
    !!settings.value &&
    !!user.value &&
    String(settings.value.creatorId) === String(user.value.id),
);

const { data: companies } = await useFetch<Company[]>(
  () => `/api/game/${gameCode}/companies`,
  { default: () => [] },
);

const { replaceCompany, applyCompanyUpdate } = useFoyerWebSocket({
  gameCode,
  getUserId: () => user.value?.id,
  players,
  companies,
  settings,
});

const userCompany = computed(() => {
  const userId = user.value?.id;
  if (userId == null) return undefined;

  return companies.value.find(
    (company) => String(company.userId) === String(userId),
  );
});

const isCompanyConfigured = computed(() => {
  const company = userCompany.value;
  return (
    !!company &&
    company.name.trim().length > 0 &&
    Object.values(COMPANY_COLOR_HEX).some(
      (color) => color.toLowerCase() === company.color.toLowerCase(),
    )
  );
});

const currentPlayer = computed(() =>
  players.value.find(
    (player) => String(player.userId) === String(user.value?.id),
  ),
);

const nonOwnerPlayers = computed(() =>
  players.value.filter(
    (player) => String(player.userId) !== String(settings.value?.creatorId),
  ),
);

const readyCount = computed(
  () => nonOwnerPlayers.value.filter((player) => player.ready).length,
);

const canStartGame = computed(
  () =>
    !!settings.value &&
    players.value.length === settings.value.nPlayers &&
    nonOwnerPlayers.value.every((player) => player.ready),
);

const primaryButtonLabel = computed(() => {
  if (activeStep.value === "foyer-setup") return "Next";
  if (isGameOwner.value) return "Start";
  return currentPlayer.value?.ready ? "Unready" : "Ready";
});

const primaryButtonDisabled = computed(() => {
  if (!stepper.value?.hasNext) return true;
  if (activeStep.value === "foyer-setup") return false;

  return isGameOwner.value ? !canStartGame.value : !currentPlayer.value;
});

async function saveCompanyConfig(config: CompanyConfig) {
  try {
    const savedCompany = await $fetch<Company>("/api/company/update", {
      method: "PATCH",
      body: {
        gameCode,
        name: config.name,
        color: COMPANY_COLOR_HEX[config.color],
      },
    });

    replaceCompany(savedCompany);

    toast.add({
      title: "Company saved",
      color: "success",
    });
  } catch (error) {
    toast.add({
      title: "Could not save company",
      description: getApiErrorMessage(
        error,
        "Failed to save company settings.",
      ),
      color: "error",
    });
  }
}

async function leaveFoyer() {
  try {
    await $fetch<{ success: true }>(`/api/foyer/${gameCode}/update`, {
      method: "PATCH",
      body: { action: "leave" },
    });

    await navigateTo("/play");
  } catch (error) {
    toast.add({
      title: "Could not leave foyer",
      description: getApiErrorMessage(error, "Failed to leave the foyer."),
      color: "error",
    });
  }
}

async function setReady(ready: boolean) {
  try {
    const company = await $fetch<Company>("/api/company/update", {
      method: "PATCH",
      body: { gameCode, ready },
    });

    applyCompanyUpdate(company);
  } catch (error) {
    toast.add({
      title: "Could not update readiness",
      description: getApiErrorMessage(error, "Failed to update readiness."),
      color: "error",
    });
  }
}

async function handlePrimaryAction() {
  if (activeStep.value === "foyer-setup") {
    stepper.value?.next();
    return;
  }

  if (isGameOwner.value) {
    await startGame();
    return;
  }

  if (currentPlayer.value) {
    const ready = !currentPlayer.value.ready;

    if (ready && !isCompanyConfigured.value) {
      toast.add({
        title: "Configure your company first",
        description:
          "Save a company name and color before setting yourself ready.",
        color: "warning",
      });
      return;
    }

    await setReady(ready);
  }
}

async function startGame() {
  if (!isCompanyConfigured.value) {
    toast.add({
      title: "Configure your company first",
      description: "Save a company name and color before starting the game.",
      color: "warning",
    });
    return;
  }

  try {
    await $fetch(`/api/game/${gameCode}/start`, { method: "POST" });
    await navigateTo(`/game/${gameCode}`);
  } catch (error) {
    toast.add({
      title: "Failure",
      description: getApiErrorMessage(error, "Could not start the game."),
      color: "error",
    });
  }
}
</script>
