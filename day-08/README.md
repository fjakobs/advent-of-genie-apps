# Day 8 — Christmas Party Fitting Room

An AI-powered personal wardrobe and virtual fitting room for the Christmas party season. Upload a full-body photo, photograph your clothes and hairstyles, and the app sorts them into a wardrobe and gives every photo a clean, shop-style look. In the fitting room you pick pieces and a hairstyle, and AI generates an image of you wearing them. **Surprise me** puts outfits together from your own wardrobe (lock the pieces you want to keep), an AI stylist suggests what to add, and you can browse generated looks and save favorites to a lookbook. Photos and looks are private to each user and can be deleted.

- **Stack:** AppKit (TypeScript, Express, React). Photos can be uploaded or taken with the camera.
- **Resources the bundle creates:** a Lakebase Postgres project (`aogc-day-08`) that scales to zero. The app creates its `fitting` schema on first start and stores the photos there.
- **Models:** `databricks-gpt-5-4-mini` with its image tool (`gpt-image-2.6-sunburst`, or the default image model if that isn't available) for categorizing, post-processing and the generated outfits, and `databricks-claude-opus-5-5` for the stylist and the Surprise me outfit picks (see `app.yaml`). All calls are made as the app's service principal, so no endpoint resource is needed.
- **How it was built:** the prompts typed into Genie app builder are in [`prompts.md`](prompts.md), and the full builder chat is in [`conversation.json`](conversation.json).

See the [main README](../README.md#deploy-an-app-to-your-workspace) for how to deploy.
