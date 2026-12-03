<script setup lang="ts">
import privacyPolicy from "~/assets/documents/privacy-policy.txt?raw";

useHead({
  title: "Privacy Policy",
});
</script>

<template>
  <LegalDocument :source="privacyPolicy" />
</template>
