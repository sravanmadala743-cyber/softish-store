# Release channels and incremental updates

Softish keeps immutable, per-product release history. `stable` and `beta` are separate channels: publishing a new stable release moves only the stable channel forward. Each release contains a complete set of platform packages, version text, release notes, and an optional patch relationship to an earlier release in the same channel. Existing approved products are seeded as their first stable release without moving or deleting their files.

## Publish a release

1. Open **Publisher dashboard** and choose **Manage release channels** under an approved product.
2. Choose `stable` for the recommended public build or `beta` for a preview build.
3. Enter the release version and notes.
4. Upload the complete installer/archive files for this release. Marking a release as beta does not alter stable.
5. Publish. The release record and its package associations are committed together. Full packages remain available for first installs and recovery.

Files are uploaded directly to private Backblaze B2 using the existing multipart upload path. The browser does not receive permanent object URLs or B2 credentials. Downloads still pass through the existing product visibility, buyer entitlement, and short-lived URL checks.

## Attach a Butler/Wharf incremental patch

Butler's patch workflow needs the old build, new build, and a compatible patch client. The publisher generates the pair locally; Softish stores and authorizes the pair but does not run Butler on the server.

Install [Butler](https://itch.io/docs/butler/installing.html), then create the patch and signature from matching build folders:

```sh
butler diff old-build/ new-build/ update.pwr
```

For a local integrity check, use Butler's `--verify` option:

```sh
butler diff --verify old-build/ new-build/ update.pwr
```

The command creates `update.pwr` and `update.pwr.sig`. In the new release form, choose the exact earlier version from the same channel and upload both files. Keep at least one complete package in the new release.

Buyers download both files and apply them to an install of the selected source version:

```sh
butler apply --staging-dir .softish-update-temp --signature update.pwr.sig update.pwr installed-game-folder
```

Replace the example filenames and folder with the downloaded files and actual install location. Butler checks the rebuilt target against the uploaded signature. A patch is not a standalone installer and cannot be applied by a normal browser download; Softish does not yet have a desktop launcher that automates this step.

## Integrity and limitations

- Patch files must have `.pwr` and `.sig` extensions, belong to the publisher's approved product, and be uploaded to private storage. They are associated with explicit source and target release IDs.
- Softish checks upload size, ownership, B2 object metadata, and stored object ETag. It does not parse/execute Butler files or run the Butler apply verification server-side.
- Publishers should generate patches with `butler diff --verify` and retain complete releases. If a patch fails, use the full package and contact the publisher.
- Full downloads remain available per channel. Patch downloads are listed only for the release pair to which they belong.
- Softish does not malware-scan publisher uploads.

Official references: [Butler build channels and pushing](https://itch.io/docs/butler/pushing.html), [offline diff/apply](https://itch.io/docs/butler/offline.html), and the [Wharf patch application specification](https://itch.io/docs/wharf/algorithms/apply.html).
