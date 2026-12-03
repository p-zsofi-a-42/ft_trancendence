<script setup lang="ts">
import termsOfService from "~/assets/documents/terms-of-service.txt?raw";

useHead({
  title: "Terms of Service",
});
</script>

<template>
  <LegalDocument :source="termsOfService" />
</template>
