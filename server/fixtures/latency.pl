# Measures live event latency and tests slow readers for scripts/server-smoke.sh.
use strict;
use warnings;
use IO::Socket::INET;
use Socket qw(SOL_SOCKET SO_RCVBUF);
use Time::HiRes qw(clock_gettime CLOCK_MONOTONIC);

my ($port, $token, $design, $queue_design) = @ARGV;
my $host = "127.0.0.1:$port";
my $base = "/api/designs/$design";

# Keep the second window attached. The sender and receiver have independent sockets.
sub socket_for_request {
    my ($request) = @_;
    my $socket = IO::Socket::INET->new(PeerAddr => "127.0.0.1", PeerPort => $port,
        Proto => "tcp", Timeout => 5) or die "Connect to desma: $!";
    $socket->autoflush(1);
    print {$socket} $request;
    return $socket;
}

local $SIG{ALRM} = sub { die "Timed out waiting for a desma event\n" };
alarm 90;
my $window = socket_for_request("GET $base/live?client=latency-reader HTTP/1.1\r\nHost: $host\r\nAuthorization: Bearer $token\r\n\r\n");
while (my $line = <$window>) { last if $line =~ /^data:.*"base"/; }

# Time each send through the corresponding run event, including the request round trip.
my @samples;
for my $i (1 .. 500) {
    my $body = qq|{"client":"latency-writer","commands":[{"id":"latency-$i","at":$i,"do":"apply","by":"you","merge":"measure","ops":[{"op":"set","id":"box-1","set":{"x":$i}}]}]}|;
    my $length = length $body;
    my $start = clock_gettime(CLOCK_MONOTONIC);
    my $send = socket_for_request("POST $base/run HTTP/1.1\r\nHost: $host\r\nAuthorization: Bearer $token\r\nContent-Type: application/json\r\nContent-Length: $length\r\nConnection: close\r\n\r\n$body");
    my $status = <$send> // "";
    $status =~ m{^HTTP/1\.1 200 } or die "Unexpected command response: $status";
    close $send;
    my $seen;
    while (my $line = <$window>) {
        next unless $line =~ /^data:.*"id":"latency-$i"/;
        $seen = 1;
        last;
    }
    die "Window stopped before command $i\n" unless $seen;
    push @samples, 1000 * (clock_gettime(CLOCK_MONOTONIC) - $start);
}
alarm 0;
@samples = sort { $a <=> $b } @samples;
printf "POST /run to second window, 500 samples: p50 %.2f ms, p95 %.2f ms\n", $samples[249], $samples[474];
close $window;

# Use a separate design so the other smoke watchers see only their own edits.
$base = "/api/designs/$queue_design";
alarm 5;
my $slow = socket_for_request("GET $base/live?client=slow HTTP/1.1\r\nHost: $host\r\nAuthorization: Bearer $token\r\n\r\n");
$slow->setsockopt(SOL_SOCKET, SO_RCVBUF, 65536) or die "Set slow receive buffer: $!";
my $fast = socket_for_request("GET $base/live?client=fast HTTP/1.1\r\nHost: $host\r\nAuthorization: Bearer $token\r\n\r\n");
for my $reader ($slow, $fast) {
    my $opened;
    while (my $line = <$reader>) { if ($line =~ /^data:.*"base"/) { $opened = 1; last; } }
    die "Window closed before opening\n" unless $opened;
}

# Stop reading the slow socket while the other receives a separate event for every request.
my $padding = 'x' x (1024 * 1024);
for my $i (1 .. 14) {
    alarm 5;
    my $edit = $i == 1
        ? qq|"do":"talk.add","comment":{"id":"queue","text":"$i$padding"}|
        : qq|"do":"talk.set","comment":"queue","set":{"text":"$i$padding"}|;
    my $body = qq|{"client":"queue-writer","commands":[{"id":"queue-$i","at":$i,$edit}]}|;
    my $length = length $body;
    my $send = socket_for_request("POST $base/run HTTP/1.1\r\nHost: $host\r\nAuthorization: Bearer $token\r\nContent-Type: application/json\r\nContent-Length: $length\r\nConnection: close\r\n\r\n$body");
    my $status = <$send> // "";
    $status =~ m{^HTTP/1\.1 200 } or die "Unexpected queue test response: $status";
    close $send;
    my $seen;
    while (my $line = <$fast>) { if ($line =~ /^data:.*"id":"queue-$i"/) { $seen = 1; last; } }
    die "Reading window stopped before queue command $i\n" unless $seen;
}

# The stalled window must have been disconnected while most events were still unsent.
alarm 5;
my $received = 0;
while (1) {
    my $count = read($slow, my $buffer, 65536);
    die "Read closed slow window: $!" unless defined $count;
    last if $count == 0;
    $received += $count;
}
die "Slow window was not disconnected at the queue limit\n" if $received >= 6 * 1024 * 1024;
close $slow;
close $fast;
alarm 0;
print "Slow window disconnected after exceeding the queue limit. Reading window received all 14 events.\n";
