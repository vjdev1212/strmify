# Third-party notices

Strmify embeds [rqbit / librqbit](https://github.com/ikatson/rqbit), version 9.1.0,
by Igor Katson and contributors, licensed under Apache License 2.0.
The unmodified upstream license is included in [LICENSE-rqbit](./LICENSE-rqbit).
The bridge uses rqbit as a library; it does not include the desktop application
or its web UI. Rust dependencies retain their respective licenses.

`librqbit-dualstack-sockets` 0.7.0 is vendored under Apache-2.0 with an iOS
platform-selection correction. Its source, license, and patch description are in
[the vendor directory](./rust/vendor/librqbit-dualstack-sockets/STRMIFY-PATCH.md).

The native bridge and library are built together by
[build-rqbit.sh](../../scripts/build-rqbit.sh). Review the generated Cargo.lock
and dependency licenses before distributing native binaries.
