# The program on the nodes

XrayR runs on the servers that customers connect to. It asks the panel for its settings and its customers, opens a port, carries their traffic and reports it. This test runs the real program, built from its source, against the new panel and the old one at the same time, and prints what it finds side by side.

It is not part of `panel check`, because it needs the source of XrayR, which is not in this repository. Run it after every change to `/mod_mu` or `/sub`, and when XrayR has a new version.

```sh
v2/tools/node-program/bring-source.sh <folder of a clone of XrayR> [<commit>]  # once, and for every new version
v2/bin/panel host v2/tools/node-program/run.sh
```

The first line sends the source of that commit to your slot on the test machine. It stays beside the worktree there, so none of it can become a file of this repository. The first run builds the program, which takes about two minutes, and keeps it for the next ones. A run takes one and a half minutes, and up to one more when the nodes were to measure their connections just while the panel was away. The last line is `RESULT node-program pass=… score=…`.

One line for each node and panel is printed, then two for everything else that has to hold. The logs of all programs and the results as JSON are in `.out/node-program` of the slot afterwards:

```sh
v2/bin/panel run --pull v2/.out/node-program -- true
```

## What runs

Each half of the run has a network of its own without a way out, and nothing listens outside of it.

| Container | Contents |
| --- | --- |
| the panel, its database and its Redis | the old panel is the reference panel in a set of its own; the new one is the worktree as it is, with its own MariaDB and Redis |
| `lab` | `src/main.ts`: the small server that everybody fetches from, the website that REALITY borrows, what stands between XrayR and the panel, and the scenario |
| `nodes` | XrayR with all nodes in one process, and a short process for each kind that it does not manage |
| `clash`, `second` | [mihomo](https://github.com/MetaCubeX/mihomo), the program in the apps for Clash, on two devices |
| `xray` | [Xray](https://github.com/XTLS/Xray-core) |

All of them together may use 4 GB. The networks have fixed addresses, because the panel only answers a node that calls from the address it knows. So one run at a time can go on on the test machine; a run in another slot waits.

- **Two client programs.** mihomo reads the file of `/sub/<token>/clash` exactly as the panel sent it, which no other program here can. Xray cannot read such a file, so `src/xray.ts` makes its settings from it, and from nothing else. One customer uses every node with Xray. Xray also stands in for mihomo on the nodes with XHTTP and mKCP, for which the file does not say enough or mihomo has nothing.
- **Between XrayR and the panel** stands `src/front.ts`, in the place of the web server of an installation. It passes on both sides unchanged and writes down every request. That is how the scenario knows when the nodes have asked or reported, instead of waiting for a fixed time, and how it can tell apart what a node reported and what the panel made of it.
- **The data** is in `src/nodes.ts` and `src/customers.ts`. Each node has a customer of its own who uses nothing else. Others are banned, expired, out of traffic, of too low a level, in another group, limited in speed or in devices, or open what a rule forbids.
- **The target** has an address of `3fff::/20`, the range for documentation. XrayR lets customers reach no private address, and it counts the older ranges for documentation as private.

## What it does

1. The apps get their files. Then some customers are banned, expire and so on, and XrayR starts, with five seconds between two cycles.
2. Everybody fetches a known number of bytes through every node. Those who may not connect try it too.
3. After two cycles it compares: who was let in, the addresses, the rules, the devices, the speeds. In a cycle in which nothing changes, every answer has to be 304.
4. All at once a customer is banned, one is added, those who were refused may connect again, one node gets another port, one another key and one another path. Every node has to follow within one cycle. That those who were refused now get in with the same file also proves that they were refused for the right reason.
5. The panel is stopped for some seconds while the traffic goes on, until every node has failed to report. Afterwards nothing may be missing and nothing may count twice.
6. At the end the bytes that were fetched, those that the nodes reported and those that the panel booked are compared for every customer.

A node may report up to 2 kB and a thousandth more than went through. In practice it is the same number to the byte, because XrayR counts what is inside of the protocol. The booked traffic may differ by one byte for each report, which is the rounding after the rate.

## What is the same with both panels and is no failure

These come from XrayR. The run prints them as notes, or makes room for them.

- **Kinds that it does not manage**: TUIC and WireGuard, which the panel has; Shadowsocks 2022 with ChaCha20; and the node types `Vmess` and `Shadowsocks-Plugin`, which its example file names but which do not start with this panel. Use `V2ray` for VMess. One node that cannot start ends the process for all nodes in the same file.
- **Hysteria 2 and a customer who is banned**: XrayR looks at who somebody is when a connection begins, and Hysteria 2 keeps one connection for everything. So the app connects again before the run looks at whether the customer is let in.
- **Traffic during a report**: only what does not flow while a node reports can be compared to the byte, so the scenario lets traffic flow between two reports.
- **Broken rules and addresses while the panel is away**: XrayR says each of them once. When nobody answers, they are gone.

One more note comes from a difference between the panels: when several nodes report the same customer at the same moment, every report counts in the new panel (`differences.md`). So only the new one has to have the right sum for the customers who use all nodes at once. For everybody else both have to.

## Whether it would notice

`--break` puts a fault between XrayR and the new panel. Neither panel is changed. Each has to end with `pass=false`, and only the half with the new panel may have failures:

```sh
v2/bin/panel host v2/tools/node-program/run.sh --break wrong-key      # XrayR has a wrong key
v2/bin/panel host v2/tools/node-program/run.sh --break renamed-field  # node_speedlimit in the list of customers has another name
v2/bin/panel host v2/tools/node-program/run.sh --break new-etag       # every answer has a new ETag
v2/bin/panel host v2/tools/node-program/run.sh --break traffic-500    # a report of traffic is answered with 500
```

## Versions

Go has the version that XrayR's `go.mod` names; `build.sh` refuses to build when that is another one. The images of Xray and mihomo are pinned by their digest in `run.sh`.
