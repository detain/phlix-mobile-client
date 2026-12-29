// ios/LocalPods/PhlixPlayer/PhlixDiscovery.swift
//
// S-monce-027 (finding mobile-once-028): the LAN multicast pump behind
// "Nearby servers". The Android twin is
// android/.../discovery/PhlixDiscoveryModule.kt; the JS seam is
// src/native/PhlixDiscovery.ts and the contract it must match byte-for-byte is
// PhlixDiscoveryInterface in src/native/types.ts. The Obj-C bridge is
// PhlixDiscovery.m.
//
// DUMB BY DESIGN (identical law to the Android arm): the native side owns only
// the socket; every protocol byte is produced and consumed in JS
// (src/services/discovery/**). It binds one ephemeral UDP socket PER protocol
// arm, joins that arm's multicast group, sends the payload to group:port,
// collects every inbound datagram for the ARM'S OWN SLICE of the window, and
// closes. It parses nothing — that is what keeps the protocol surface
// unit-testable on node and adds no socket dependency to package.json.
//
// Window law (S-monce-027 round 1): every arm gets its OWN deadline — arm i
// collects until start + timeout·(i+1)/n. One deadline shared by a sequential
// send→collect loop starves every arm after the first: the SSDP collect
// consumed the whole window, setReceiveTimeout computed 0 for the mDNS arm,
// and its query went out only after the window had already closed.
//
// iOS local-network privacy: the FIRST multicast send triggers the OS
// "allow access to local network" prompt. Info.plist already carries
// NSLocalNetworkUsageDescription (the M-MOBILE-03 block, ios/PhlixMobile/
// Info.plist:94) — the declaration half. A DENIAL surfaces here as a socket
// send failure; the arm rejects E_DISCOVERY_PERM so the screen can say why
// nothing appeared. The prompt itself and the real reception are DEVICE-ONLY
// and recorded OWED as DV-004 (docs/device-verification.md) — no simulator
// exercises the local-network gate, and no node process sees multicast.
//
// Why ephemeral (port 0), not :1900/:5353: an SSDP search response and an mDNS
// QU answer are both delivered UNICAST to the socket's ephemeral source port,
// so binding a well-known port would only collide with another responder.
//
// Uses only Foundation + Darwin POSIX sockets — no new framework, so the
// podspec's s.frameworks list is UNCHANGED (adding a framework there would
// force a macOS CocoaPods regen, the exact blocker that owner-skipped
// S-monce-006).
import Foundation
import Darwin
import React

@objc(PhlixDiscovery)
class PhlixDiscovery: NSObject {

    @objc static func requiresMainQueueSetup() -> Bool { return false }

    /** Cap collected datagrams so a chatty segment cannot balloon memory. */
    private static let maxDatagrams = 200
    private static let maxDatagramBytes = 2048

    @objc(runProbe:timeoutMs:resolver:rejecter:)
    func runProbe(
        _ requestsJson: String,
        timeoutMs: NSNumber,
        resolver resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        // The whole window runs off the bridge thread; RN never blocks there.
        DispatchQueue.global(qos: .userInitiated).async {
            guard let requests = self.parseRequests(requestsJson) else {
                reject("E_DISCOVERY_ARGS", "requestsJson is not a valid array", nil)
                return
            }
            let timeout = Int(truncating: timeoutMs)
            let start = Date()
            var captured: [[String: String]] = []
            let n = max(1, requests.count)

            for (i, req) in requests.enumerated() {
                // Window law: arm i gets its OWN deadline —
                // start + timeout·(i+1)/n — so the SSDP collect can no
                // longer consume the whole window and leave the mDNS query
                // to be sent after it closed (the round-1 defect: one
                // shared deadline made setReceiveTimeout compute 0 for the
                // second arm, so mDNS could never round-trip).
                let armDeadline = start.addingTimeInterval(
                    TimeInterval(timeout) * Double(i + 1) / Double(n) / 1000.0
                )
                guard let fd = self.openSocket() else { continue }
                defer { close(fd) }
                self.joinGroup(req.group, on: fd)
                self.setReceiveTimeout(fd, remaining: armDeadline.timeIntervalSinceNow)
                guard self.send(req.payload, to: req.group, port: req.port, on: fd) else {
                    // A send refused with nothing captured yet is the local-
                    // network denial signature (the gate drops the first
                    // multicast when the user has not granted access).
                    if captured.isEmpty {
                        reject("E_DISCOVERY_PERM", "local network send refused", nil)
                        return
                    }
                    continue
                }
                self.collect(from: fd, proto: req.protocol, deadline: armDeadline, into: &captured)
            }

            if let data = try? JSONSerialization.data(withJSONObject: captured, options: []),
               let s = String(data: data, encoding: .utf8) {
                resolve(s)
            } else {
                resolve("[]")
            }
        }
    }

    private struct ProbeRequest {
        let protocol: String
        let group: String
        let port: Int
        let payload: Data
    }

    private func parseRequests(_ json: String) -> [ProbeRequest]? {
        guard let data = json.data(using: .utf8),
              let arr = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else {
            return nil
        }
        var out: [ProbeRequest] = []
        for o in arr {
            guard let proto = o["protocol"] as? String, proto == "ssdp" || proto == "mdns" else { continue }
            guard let group = o["group"] as? String, !group.isEmpty else { continue }
            guard let port = (o["port"] as? NSNumber)?.intValue, port >= 1, port <= 65535 else { continue }
            guard let b64 = o["payloadBase64"] as? String, let payload = Data(base64Encoded: b64) else { continue }
            out.append(ProbeRequest(protocol: proto, group: group, port: port, payload: payload))
        }
        return out
    }

    private func openSocket() -> Int32? {
        let fd = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
        if fd < 0 { return nil }
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        var ttl: UInt8 = 2 // LAN-scoped; never leaves the segment
        setsockopt(fd, IPPROTO_IP, IP_MULTICAST_TTL, &ttl, socklen_t(MemoryLayout<UInt8>.size))
        // Bind ephemeral (port 0) on INADDR_ANY so the unicast reply lands here.
        var addr = sockaddr_in()
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = in_port_t(0)
        addr.sin_addr = in_addr(s_addr: in_addr_t(0)) // INADDR_ANY, host order
        let bound = withUnsafePointer(to: &addr) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        if bound < 0 { close(fd); return nil }
        return fd
    }

    private func joinGroup(_ group: String, on fd: Int32) {
        var mreq = ip_mreq()
        mreq.imr_multiaddr.s_addr = inet_addr(group)
        mreq.imr_interface.s_addr = in_addr_t(0) // INADDR_ANY: default interface
        _ = setsockopt(fd, IPPROTO_IP, IP_ADD_MEMBERSHIP, &mreq, socklen_t(MemoryLayout<ip_mreq>.size))
    }

    private func setReceiveTimeout(_ fd: Int32, remaining: TimeInterval) {
        let secs = max(0, Int(remaining))
        var tv = timeval(tv_sec: secs, tv_usec: Int32((remaining - Double(secs)) * 1_000_000))
        _ = setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))
    }

    private func send(_ payload: Data, to group: String, port: Int, on fd: Int32) -> Bool {
        var addr = sockaddr_in()
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = in_port_t(port).bigEndian
        addr.sin_addr.s_addr = inet_addr(group)
        return payload.withUnsafeBytes { raw in
            withUnsafePointer(to: &addr) { p in
                p.withMemoryRebound(to: sockaddr.self, capacity: 1) { sp in
                    Darwin.sendto(fd, raw.baseAddress, payload.count, 0, sp, socklen_t(MemoryLayout<sockaddr_in>.size)) >= 0
                }
            }
        }
    }

    /** Drain datagrams until the deadline. SO_RCVTIMEO makes recvfrom return
     *  EAGAIN in slices, so the loop re-checks the deadline and exits cleanly
     *  instead of blocking past it. */
    private func collect(from fd: Int32, proto: String, deadline: Date, into out: inout [[String: String]]) {
        var buf = [UInt8](repeating: 0, count: PhlixDiscovery.maxDatagramBytes)
        while out.count < PhlixDiscovery.maxDatagrams && Date() < deadline {
            let n = buf.withUnsafeMutableBytes { rawPtr -> Int in
                var srcAddr = sockaddr_in()
                var addrLen = socklen_t(MemoryLayout<sockaddr_in>.size)
                return withUnsafeMutablePointer(to: &srcAddr) { ap in
                    ap.withMemoryRebound(to: sockaddr.self, capacity: 1) { sap in
                        recvfrom(fd, rawPtr.baseAddress, PhlixDiscovery.maxDatagramBytes, 0, sap, &addrLen)
                    }
                }
            }
            if n > 0 {
                let data = Data(bytes: buf, count: Int(n))
                out.append(["protocol": proto, "data": data.base64EncodedString()])
            }
            // n <= 0: EAGAIN (timeout slice elapsed) or a hard error; the
            // while-condition's deadline check decides whether to loop again.
        }
    }
}
