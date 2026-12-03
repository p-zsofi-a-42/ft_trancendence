<template>
  <div class="flex w-full max-w-5xl flex-col gap-20 px-4 py-12">
    <section class="flex flex-col items-center gap-6 text-center">
      <h1 class="font-heading text-5xl sm:text-6xl">SimConomy</h1>
      <p class="max-w-2xl text-lg text-text-muted">
        Start a company, hire a team, set your price and fight for customers.
        Play against your friends and see whose startup is worth the most.
      </p>
      <div class="flex flex-wrap justify-center gap-3">
        <UButton
          v-for="cta in ctas"
          :key="cta.to"
          :to="cta.to"
          :variant="cta.variant"
          size="xl"
        >
          {{ cta.label }}
        </UButton>
      </div>
    </section>

    <section class="flex flex-col gap-8">
      <h2 class="text-center text-3xl">How it works</h2>
      <ol class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <li v-for="(step, index) in steps" :key="step.title" class="flex">
          <UCard
            variant="foyer"
            :ui="{ root: 'w-full', body: 'flex flex-col gap-2' }"
          >
            <UIcon :name="step.icon" class="size-8 text-primary" />
            <h3 class="text-xl">{{ index + 1 }}. {{ step.title }}</h3>
            <p class="text-sm text-text-muted">{{ step.text }}</p>
          </UCard>
        </li>
      </ol>
    </section>

    <section
      class="flex flex-col items-center gap-4 rounded-2xl bg-elevated/50 p-8 text-center"
    >
      <h2 class="text-3xl">Ready to build your empire?</h2>
      <div class="flex flex-wrap justify-center gap-3">
        <UButton
          v-for="cta in ctas"
          :key="cta.to"
          :to="cta.to"
          :variant="cta.variant"
          size="xl"
        >
          {{ cta.label }}
        </UButton>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
const { loggedIn } = useUserSession();

const ctas = computed(() =>
  loggedIn.value
    ? [{ label: "Play now", to: "/play", variant: "solid" as const }]
    : [
        { label: "Register", to: "/register", variant: "solid" as const },
        { label: "Login", to: "/login", variant: "outline" as const },
      ],
);

const steps = [
  {
    icon: "i-myOwn-users",
    title: "Gather your rivals",
    text: "Create a game and share its code, or join a friend's game with theirs.",
  },
  {
    icon: "i-myOwn-building",
    title: "Run your company",
    text: "Each round, decide how many developers and salespeople to hire and what to charge.",
  },
  {
    icon: "i-myOwn-gamepad-2",
    title: "Outplay the market",
    text: "Win customers with quality and price while keeping costs under control.",
  },
  {
    icon: "i-myOwn-profit",
    title: "Compare the results",
    text: "After the last round, the company with the highest valuation wins.",
  },
];
</script>