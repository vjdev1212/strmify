# Strmify iOS compatibility patch

Source: crates.io `librqbit-dualstack-sockets` 0.7.0, from
https://github.com/ikatson/librqbit-dualstack-sockets, Apache-2.0 (see LICENSE).

The runtime fix changes two platform conditions in `src/bind_device.rs`:
`target_os = "macos"` becomes `target_vendor = "apple"`. This selects socket2's
interface-index APIs for iOS too, rather than its unavailable Linux `bind_device`
method. Linux, Android, and Windows conditions retain their previous behavior.

The vendored copy is runtime-only: upstream test files, their module declarations,
the test-only address helper, development dependencies, and the upstream README
are omitted. The required runtime modules and original license are retained.

The root crate uses a Cargo patch so all rqbit dependencies share this copy.
Remove the patch when an upstream release contains the equivalent iOS fix.
