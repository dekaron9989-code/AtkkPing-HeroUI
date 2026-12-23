$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)

if (-not ('AtkkIcmpNative' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class AtkkIcmpNative
{
    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    public struct IP_OPTION_INFORMATION
    {
        public byte Ttl;
        public byte Tos;
        public byte Flags;
        public byte OptionsSize;
        public IntPtr OptionsData;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    public struct ICMP_ECHO_REPLY
    {
        public uint Address;
        public uint Status;
        public uint RoundTripTime;
        public ushort DataSize;
        public ushort Reserved;
        public IntPtr Data;
        public IP_OPTION_INFORMATION Options;
    }

    [DllImport("ICMP.dll", SetLastError = true)]
    public static extern IntPtr IcmpCreateFile();

    [DllImport("ICMP.dll", SetLastError = true)]
    public static extern bool IcmpCloseHandle(IntPtr handle);

    [DllImport("ICMP.dll", SetLastError = true)]
    public static extern uint IcmpSendEcho(
        IntPtr IcmpHandle,
        uint DestinationAddress,
        IntPtr RequestData,
        ushort RequestSize,
        ref IP_OPTION_INFORMATION RequestOptions,
        IntPtr ReplyBuffer,
        uint ReplySize,
        uint Timeout);
}
'@
}

function Get-StatusText([uint32]$code) {
  switch ($code) {
    0 { return '' }
    11001 { return 'Buffer too small.' }
    11002 { return 'Destination net unreachable.' }
    11003 { return 'Destination host unreachable.' }
    11004 { return 'Destination protocol unreachable.' }
    11005 { return 'Destination port unreachable.' }
    11006 { return 'No resources.' }
    11007 { return 'Bad option.' }
    11008 { return 'Hardware error.' }
    11009 { return 'Packet too big.' }
    11010 { return 'Request timed out.' }
    11011 { return 'Bad request.' }
    11012 { return 'Bad route.' }
    11013 { return 'TTL expired transit.' }
    11014 { return 'TTL expired reassemble.' }
    11015 { return 'Parameter problem.' }
    11016 { return 'Source quench.' }
    11017 { return 'Option too big.' }
    11018 { return 'Bad destination.' }
    11032 { return 'Negotiating IP security.' }
    11050 { return 'General failure.' }
    default { return "Unknown error code= $code" }
  }
}

$handle = [AtkkIcmpNative]::IcmpCreateFile()
if ($handle -eq [IntPtr](-1)) {
  $err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
  [Console]::Out.WriteLine(("{0}" -f (@{ type = 'fatal'; message = "Fatal Error -- can not get ICMP handle. (code=$err)" } | ConvertTo-Json -Compress)))
  [Console]::Out.Flush()
  exit 1
}

$replyStructSize = [Runtime.InteropServices.Marshal]::SizeOf([type]'AtkkIcmpNative+ICMP_ECHO_REPLY')
$payload = [byte[]]([Text.Encoding]::ASCII.GetBytes('abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'))

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  try {
    $req = $line | ConvertFrom-Json
    if ($req.cmd -eq 'exit') { break }
    if ($req.cmd -ne 'ping') { continue }

    $id = $req.id
    $hostName = [string]$req.host
    $timeout = [uint32]([Math]::Max(1, [Math]::Min(60000, [int]$req.timeout)))
    $ttl = [byte]([Math]::Max(1, [Math]::Min(255, [int]$req.ttl)))
    $size = [int]$req.size
    if ($size -lt 0) { $size = 0 }
    if ($size -gt 65500) { $size = 65500 }
    if ($req.df) { $flags = [byte]2 } else { $flags = [byte]0 }
    $address = 0

    try {
      $ips = [System.Net.Dns]::GetHostAddresses($hostName)
      $ipv4 = $ips | Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork } | Select-Object -First 1
      if ($null -eq $ipv4) { throw 'No IPv4 address' }
      $address = [BitConverter]::ToUInt32($ipv4.GetAddressBytes(), 0)
    } catch {
      $res = @{ type = 'result'; id = $id; ok = $false; status = 11003; error = "Cannot resolve $hostName (code=11003)"; host = $hostName; size = $size }
      [Console]::Out.WriteLine(($res | ConvertTo-Json -Compress))
      [Console]::Out.Flush()
      continue
    }

    $reqData = [Runtime.InteropServices.Marshal]::AllocHGlobal([Math]::Max(1, $size))
    try {
      if ($size -gt 0) {
        $buf = New-Object byte[] $size
        for ($i = 0; $i -lt $size; $i++) { $buf[$i] = $payload[$i % $payload.Length] }
        [Runtime.InteropServices.Marshal]::Copy($buf, 0, $reqData, $size)
      }
      $opt = New-Object 'AtkkIcmpNative+IP_OPTION_INFORMATION'
      $opt.Ttl = $ttl
      $opt.Tos = 0
      $opt.Flags = $flags
      $opt.OptionsSize = 0
      $opt.OptionsData = [IntPtr]::Zero

      $replySize = [uint32]($replyStructSize + 8 + $size)
      $replyBuffer = [Runtime.InteropServices.Marshal]::AllocHGlobal([int]$replySize)
      try {
        $count = [AtkkIcmpNative]::IcmpSendEcho($handle, $address, $reqData, [uint16]$size, [ref]$opt, $replyBuffer, $replySize, $timeout)
        if ($count -gt 0) {
          $reply = [Runtime.InteropServices.Marshal]::PtrToStructure($replyBuffer, [type]'AtkkIcmpNative+ICMP_ECHO_REPLY')
          $st = [uint32]$reply.Status
          $rtt = [uint32]$reply.RoundTripTime
          $rttl = [int]$reply.Options.Ttl
          $bytes = [uint16]$reply.DataSize
          $ipBytes = [BitConverter]::GetBytes([uint32]$reply.Address)
          $replyIp = [string]::Join('.', $ipBytes)
          $res = @{
            type = 'result'; id = $id; ok = ($st -eq 0); status = $st;
            error = (Get-StatusText $st); rtt = $rtt; ttl = $rttl;
            bytes = $bytes; address = $replyIp; host = $hostName; size = $size;
            timedOut = ($st -eq 11010)
          }
        } else {
          $err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
          $res = @{ type = 'result'; id = $id; ok = $false; status = $err; error = "IcmpSendEcho failed (code=$err)"; timedOut = $false; host = $hostName; size = $size }
        }
      } finally {
        [Runtime.InteropServices.Marshal]::FreeHGlobal($replyBuffer)
      }
    } finally {
      [Runtime.InteropServices.Marshal]::FreeHGlobal($reqData)
    }
    [Console]::Out.WriteLine(($res | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  } catch {
    $res = @{ type = 'result'; id = -1; ok = $false; error = $_.Exception.Message }
    [Console]::Out.WriteLine(($res | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
}

[void][AtkkIcmpNative]::IcmpCloseHandle($handle)
