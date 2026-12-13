---
title: Domain Packs
description: Share a policy across projects by committing a versioned directory of Shape modules.
---

A domain pack is a directory of ordinary `.shape` files. Commit the exact
files you reviewed. Shape reads them locally, so there is no registry,
download step or separate lockfile.

## Layout

Suppose several teams need to keep publishing history. Put their shared
policy in `shape/vendor/durable-history/v1/durable-history.shape`.

```shape
module domain.history.v1

trait DurableHistory<T: Resource> {
  forbid final HardDelete<T>
}
```

In `shape/project.shape`, add your project's stricter retention policy
under its own name.

```shape
module publishing

import domain.history.v1

trait PublishingRetention<T: Resource> {
  forbid final Truncate<T>
}

resource PublishingHistory : DurableHistory, PublishingRetention
```

From the project root run

```bash
shp check
shp explain PublishingHistory
```

Look for both `HardDelete<PublishingHistory>` and
`Truncate<PublishingHistory>` under final forbidden effects. Each team can
add protections without editing the shared files.

## Installing and importing

**Installing a pack loads its rules.** By default Shape reads the files
under `shape/`, including `shape/vendor/`. A rule in a vendored file takes
effect even if the project never imports its module. This one would
prohibit call cycles throughout the project.

```shape
module domain.no_cycles.v1

rule no_call_cycles {
  forbid hypercycle over calls
}
```

**An import makes names shorter.** It lets you write `DurableHistory`
instead of `domain.history.v1::DurableHistory`. A qualified name works
without an import. An import alone never loads a file or confirms that
the module exists.

If you run `shp check shape/project.shape`, you replace discovery with that
one file. Expect `unknown trait` because the vendored declaration is
missing. Check from the root with no file arguments to include the pack.

## Changing a pack

A local declaration wins over an imported name. Defining your own
`DurableHistory` could silently hide the vendored protection in a plain
check. Use distinct names. Qualify a reference if two imports supply it.

Bare prelude names such as `AppendOnly` win over imports. A local or
global declaration that shadows a prelude trait must keep all its final
forbids. Shape reports any missing protection and continues enforcing it.

## Pinning and updates

1. Record the upstream URL and exact revision beside the pack. Check that
   the files already pass `shp fmt --check`. Formatting rewrites files and
   drops comments.
2. Replace the vendored directory with the reviewed revision. Update
   imports and qualified names if the module version changes. Leaving an
   old version installed keeps its rules active.
3. Review the diff for removed rules and narrower protections. Run
   `shp fmt --check`, `shp check` and `shp check --since origin/main`.
4. Inspect each affected resource with `shp explain`. Take any deliberate
   loss of protection to the [decision owner](/shapelang/guides/ci/#approve-a-rule-loosening).
