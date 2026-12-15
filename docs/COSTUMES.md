# Bifrost costumes

A host can share cosmetic outfits with everyone using that host's Bifrost client. Players can wear one outfit per character. Their equipped items, stats, skills and hitboxes stay the same. No GRF edits, item IDs, SPR conversion or rAthena restart are needed.

## Try an outfit

1. Sign in to the local admin page and open **Costumes**. Choose **Import JSON** for an existing pack, or start a new draft with **+ Add PNG**.
2. Leave **Available** checked and choose **Publish costume**. Use artwork you have permission to share. Anyone with the invite can fetch published artwork.
3. In game, open **Field Journal → Wardrobe**. Select the outfit and turn the preview with the arrows. **Wear** saves it for this character. **Remove** restores the normal appearance.
4. Other clients check for changes every 12 seconds. Reopen the Wardrobe tab to refresh the list immediately.

Uncheck **Available** and publish again to hide a look temporarily. Re-enabling it restores previous wearers. Deleting it also clears their choices. Players may still have downloaded copies of the images.

## Make a costume

Choose **+ New costume**, give it a name and select **+ Add PNG**. Start with a transparent 32 × 32 hat. Use **Head**, one row and one column. Drag on the fitting guide to move the selected layer. Negative Y moves it up. **Hide headgear** and **Hide robe** suppress the corresponding equipment art while the costume is visible.

The guide approximates a standing character. Check the fit on the intended job in the Wardrobe and while walking, sitting and attacking. The client follows the body sprite's attachment point. Wide clothing can clip on some jobs and poses.

| Attachment | Where the layer is drawn |
| --- | --- |
| Feet | Behind the character, centered at ground level |
| Back | Behind the body, in front when facing away |
| Body | Above the body and below the head |
| Head | Above the head and native accessories |
| Foreground | Above the other costume layers |

Layers in the same slot draw in list order. All slots except Feet follow the body's head attachment point. Offsets run from −128 to 128 pixels and scale from 10% to 300%.

### Sprite sheets

Use equal cells with no gutters. Columns are animation frames, from 1 to 16. Use one row for all views or eight rows in this order, top to bottom.

| Row | View |
| --- | --- |
| 1 | Front |
| 2 | Front left |
| 3 | Left |
| 4 | Back left |
| 5 | Back |
| 6 | Back right |
| 7 | Right |
| 8 | Front right |

For example, four animation frames of a 32 × 32 hat in eight directions need a 128 × 256 PNG. Set **Frame columns** to 4 and **Directional rows** to 8. Set **Frame time** to 150 ms for a 600 ms loop, or 0 to follow the character's action progress. A standing portrait shows the first pose-synced frame.

## Share and back up

**Export JSON** saves the current draft including the images. **Import JSON** opens it for preview on another host. Publishing an existing pack ID replaces that outfit for everyone wearing it. Change the ID to create a separate version. Use 1–40 lowercase letters, digits and hyphens with a letter or digit first.

A pack holds 1–8 layers with at most 1,048,576 pixels across all sheets. Each PNG can be up to 1,050,000 bytes before and after processing. A displayed cell can be up to 192 pixels per side. The host accepts up to 64 costumes and 16 million characters of stored pack JSON. The editor embeds PNG bytes as base64 in each layer's `png` field. Packs contain data only.

Back up both files under `.bifrost/world/`. Artwork and layer settings live in `costumes.json`. Character selections live in `costume-choices.json`, so changing outfits only writes the small choices file. Clients fetch image sheets when needed and share identical textures between wearers.
