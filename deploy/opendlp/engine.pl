#!/usr/bin/perl
# Máy dò dữ liệu nhạy cảm của QLDT, phát triển từ OpenDLP 0.5.1
# (bin/agentless-unix.pl: do_grep, do_luhn, do_unzip, filterme; web/etc/default_regexes).
#
# Copyright Andrew Gavin 2009-2012 (OpenDLP)
# Sửa đổi năm 2026 cho QLDT; danh sách thay đổi ở README.md cùng thư mục.
#
# OpenDLP is free software: you can redistribute it and/or modify
# it under the terms of the GNU General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version. It is distributed WITHOUT ANY WARRANTY;
# see the GNU General Public License (LICENSE) for more details.
use strict;
use warnings;
use utf8;
use Encode qw(decode FB_CROAK);
use File::Temp;
use HTTP::Daemon;
use HTTP::Response;
use JSON::PP;
use MIME::Base64 qw(decode_base64);
use POSIX qw(floor WNOHANG);
use Archive::Zip qw(:ERROR_CODES);

binmode STDERR, ':utf8';
use constant { VERSION => 'OpenDLP 0.5.1-qldt.1', MAX_BODY => 115 * 1024 * 1024, MAX_TEXT => 16 * 1024 * 1024, MAX_ENTRIES => 3000, MAX_DEPTH => 3, TIMEOUT => 45, WORKERS => 4 };
my $JSON = JSON::PP->new->utf8->canonical;
my $TOKEN = $ENV{OPENDLP_TOKEN} // '';
Archive::Zip::setErrorHandler( sub { } );

sub load_patterns {
    my @rules;
    open( my $fh, '<:utf8', $ENV{OPENDLP_PATTERNS} // '/app/patterns.conf' ) or die "Không đọc được patterns.conf\n";
    while ( my $line = <$fh> ) {
        chomp $line;
        next if $line =~ /^\s*(#|$)/;
        my ( $code, $label, $level, $check, $regex ) = split( /\|/, $line, 5 );
        push @rules, { code => $code, label => $label, level => $level + 0, check => $check, regex => $regex };
    }
    return @rules;
}

# ── Lấy chữ từ tệp ──
sub entities {
    my $text = shift;
    my %named = ( lt => '<', gt => '>', quot => '"', apos => "'", amp => '&' );
    $text =~ s/&#x([0-9a-f]{1,6});/chr hex $1/gie;
    $text =~ s/&#(\d{1,7});/chr $1/ge;
    $text =~ s/&(lt|gt|quot|apos|amp);/$named{$1}/g;
    return $text;
}

# Word cắt một số thành nhiều đoạn <w:t>, nên bỏ thẻ trước khi dò. Bản gốc dò thẳng trên XML và bỏ sót.
sub office_text {
    my $xml = shift;
    $xml =~ s/<w:(instrText|delText)\b[^>]*>.*?<\/w:\1>//gs;
    $xml =~ s/<(?:w:tab|w:br|w:cr)\b[^>]*>/ /g;
    # Các ô cùng hàng ở cùng một dòng, để nhãn ở ô trái đi với số ở ô phải.
    $xml =~ s/<\/w:p>\s*<\/w:tc>/ /g;
    $xml =~ s/<\/(?:w:p|a:p|si|row)>/\n/g;
    $xml =~ s/<\/c>/ /g;
    $xml =~ s/<[^>]*>//g;
    return entities($xml);
}

sub utf8_text { my $bytes = shift; my $copy = $bytes; my $text = eval { decode( 'UTF-8', $copy, FB_CROAK ) }; return defined $text ? $text : undef; }

sub pdf_text {
    my $bytes = shift;
    my $tmp = File::Temp->new( SUFFIX => '.pdf' );
    binmode $tmp; print {$tmp} $bytes; $tmp->flush;
    # Dạng danh sách: không qua shell. Bản gốc ghép tham số vào chuỗi lệnh.
    open( my $out, '-|', 'pdftotext', '-q', '-enc', 'UTF-8', $tmp->filename, '-' ) or return undef;
    local $/; my $text = <$out>; close $out;
    return defined $text ? utf8_text($text) : undef;
}

sub extract {
    my ( $bytes, $name, $depth, $state ) = @_;
    return if $state->{size} > MAX_TEXT && ( $state->{truncated} = 1 );
    my $add = sub { my $text = shift; return unless defined $text && $text =~ /\S/; $state->{size} += length $text; push @{ $state->{parts} }, [ $name, $text ]; $state->{read} = 1; };
    if ( $bytes =~ /^PK\x03\x04/ ) {
        return if $depth >= MAX_DEPTH && ( $state->{truncated} = 1 );
        open( my $fh, '+<', \$bytes ) or return;
        my $zip = Archive::Zip->new;
        return unless $zip->readFromFileHandle($fh) == AZ_OK;
        my @members = grep { !$_->isDirectory } $zip->members;
        $state->{truncated} = 1 if @members > MAX_ENTRIES;
        my $office = grep { $_->fileName eq '[Content_Types].xml' } @members;
        my $count = 0;
        for my $member (@members) {
            last if ++$count > MAX_ENTRIES;
            my $file = $member->fileName;
            next if $office && $file !~ m{^(word/(document|header\d*|footer\d*|footnotes|endnotes|comments)|xl/(sharedStrings|worksheets/[^/]+)|ppt/slides/[^/]+|docProps/core)\.xml$|/embeddings/};
            if ( $state->{size} + $member->uncompressedSize > MAX_TEXT ) { $state->{truncated} = 1; next; }
            my $content = $member->contents;
            next unless defined $content;
            if ( $office && $file =~ /\.xml$/ ) { local $_; my $text = utf8_text($content); $add->( office_text($text) ) if defined $text; }
            else { extract( $content, "$name:$file", $depth + 1, $state ); }
        }
        return;
    }
    return $add->( pdf_text($bytes) ) if $bytes =~ /^%PDF-/;
    # Ảnh và phim không có chữ để dò; OpenDLP không nhận dạng chữ trong ảnh.
    return if $bytes =~ /^(\x89PNG|\xFF\xD8\xFF|GIF8|RIFF|BM|\x00\x00\x00.ftyp)/s;
    my $text = utf8_text($bytes);
    return $add->($text) if defined $text && $text !~ /\x00/;
    # Tệp .doc, .xls đời cũ: chữ nằm rải rác, mỗi ký tự kèm một byte 0.
    ( my $flat = $bytes ) =~ s/\x00//g;
    $flat =~ s/[^\x20-\x7E\r\n\t]+/ /g;
    $add->($flat);
}

# ── Dò mẫu ──
sub luhn {
    my ( $sum, $alternate ) = ( 0, 0 );
    for my $n ( reverse split //, shift ) { if ($alternate) { $n *= 2; $n -= 9 if $n > 9; } $sum += $n; $alternate = !$alternate; }
    return $sum % 10 == 0;
}

my %PROVINCE = map { $_ => 1 } ( '001', '002', '004', '006', '008', '010', '011', '012', '014', '015', '017', '019', '020', '022', '024', '025', '026', '027', '030', '031', '033', '034', '035', '036', '037', '038', '040', '042', '044', '045', '046', '048', '049', '051', '052', '054', '056', '058', '060', '062', '064', '066', '067', '068', '070', '072', '074', '075', '077', '079', '080', '082', '083', '084', '086', '087', '089', '091', '092', '093', '094', '095', '096' );
my %CHECK = (
    none => sub { 1 },
    luhn => \&luhn,
    # Ba số đầu là mã tỉnh, số thứ tư ghép giới tính với thế kỷ sinh, hai số tiếp là năm sinh.
    cccd => sub { my $d = shift; return 0 unless length $d == 12 && $PROVINCE{ substr $d, 0, 3 }; my ( $sex, $yy ) = ( substr( $d, 3, 1 ), substr( $d, 4, 2 ) ); my $year = $sex <= 1 ? 1900 + $yy : $sex <= 3 ? 2000 + $yy : 0; return $year >= 1910 && $year <= (localtime)[5] + 1900; },
    mst => sub { my @d = split //, substr( shift, 0, 10 ); my @w = ( 31, 29, 23, 19, 17, 13, 7, 5, 3 ); my $sum = 0; $sum += $d[$_] * $w[$_] for 0 .. 8; return ( 10 - $sum % 11 ) == $d[9]; },
);

# Che 75% đầu như OpenDLP; mật khẩu che hết.
sub mask {
    my ( $text, $all ) = @_;
    return 'X' x 8 if $all;
    my $keep = floor( length($text) * .75 );
    return join '', map { $_ <= $keep ? 'X' : substr( $text, $_, 1 ) } 0 .. length($text) - 1;
}

sub grep_text {
    my ( $rules, $parts ) = @_;
    my %found;
    for my $rule (@$rules) {
        my $regex = eval { no warnings; qr/$rule->{regex}/ };
        die { status => 422, message => "Biểu thức của mẫu $rule->{code} không hợp lệ" } unless defined $regex;
        # Mỗi mẫu tự có phép kiểm tra. Bản gốc giữ cờ "là số thẻ" sang mẫu kế tiếp nên bỏ sót kết quả.
        my $check = $CHECK{ $rule->{check} || 'none' } || $CHECK{none};
        for my $part (@$parts) {
            my ( $name, $text ) = @$part;
            while ( $text =~ /$regex/g ) {
                my $match = defined $1 ? $1 : $&;
                if ( !length $match ) { pos($text) = ( pos($text) // 0 ) + 1; last if pos($text) > length $text; next; }
                ( my $digits = $match ) =~ s/\D//g;
                next unless $check->($digits);
                my $hit = $found{ $rule->{code} } ||= { code => $rule->{code}, label => $rule->{label}, level => $rule->{level}, count => 0, distinct => {}, samples => [] };
                $hit->{count}++;
                my $key = $digits || lc $match;
                next if $hit->{distinct}{$key}++;
                push @{ $hit->{samples} }, mask( $match, $rule->{code} eq 'CREDENTIAL' ) if @{ $hit->{samples} } < 3;
            }
        }
    }
    return [ map { my $hit = $_; $hit->{distinct} = scalar keys %{ $hit->{distinct} }; $hit } sort { $b->{level} <=> $a->{level} || $a->{code} cmp $b->{code} } values %found ];
}

# ── Phục vụ ──
my @BUILTIN = load_patterns();
sub answer { my ( $client, $status, $body ) = @_; $client->send_response( HTTP::Response->new( $status, undef, [ 'Content-Type' => 'application/json', 'Connection' => 'close' ], $JSON->encode($body) ) ); }

sub serve {
    my $client = shift;
    $client->timeout(20);
    my $request = $client->get_request or return;
    my $path = $request->uri->path;
    return answer( $client, 200, { ok => JSON::PP::true, engine => VERSION } ) if $request->method eq 'GET' && $path eq '/health';
    return answer( $client, 401, { message => 'Sai mã truy cập' } ) if length $TOKEN && ( $request->header('X-Token') // '' ) ne $TOKEN;
    return answer( $client, 200, { engine => VERSION, rules => \@BUILTIN } ) if $request->method eq 'GET' && $path eq '/rules';
    return answer( $client, 404, { message => 'Không có đường dẫn này' } ) unless $request->method eq 'POST' && $path eq '/scan';
    return answer( $client, 413, { message => 'Tệp quá lớn' } ) if length( $request->content ) > MAX_BODY;
    my $options = eval { $JSON->decode( decode_base64( $request->header('X-Options') // 'e30=' ) ) };
    return answer( $client, 400, { message => 'X-Options không hợp lệ' } ) unless ref $options eq 'HASH';
    my %off = map { $_ => 1 } @{ $options->{disabled} || [] };
    my @rules = ( ( grep { !$off{ $_->{code} } } @BUILTIN ), map { { %$_, check => 'none' } } @{ $options->{custom} || [] } );
    my $state = { size => 0, parts => [] };
    extract( $request->content, 'tệp', 0, $state );
    my $findings = eval { grep_text( \@rules, $state->{parts} ) };
    if ( my $error = $@ ) { return answer( $client, $error->{status}, { message => $error->{message} } ) if ref $error; die $error; }
    answer( $client, 200, { engine => VERSION, findings => $findings, readable => $state->{read} ? JSON::PP::true : JSON::PP::false, truncated => $state->{truncated} ? JSON::PP::true : JSON::PP::false, characters => $state->{size} } );
}

$| = 1;
my $daemon = HTTP::Daemon->new( LocalAddr => $ENV{OPENDLP_LISTEN} // '0.0.0.0', LocalPort => 8090, ReuseAddr => 1, Listen => 32 ) or die "Không mở được cổng 8090: $!\n";
print STDERR VERSION . " sẵn sàng, " . scalar(@BUILTIN) . " mẫu\n";
$SIG{TERM} = $SIG{INT} = sub { exit 0 };
my $running = 0;
while (1) {
    while ( $running > 0 && waitpid( -1, $running >= WORKERS ? 0 : WNOHANG ) > 0 ) { $running--; }
    my $client = $daemon->accept or next;
    my $pid = fork;
    if ( !defined $pid ) { $client->close; next; }
    if ( $pid == 0 ) {
        $daemon->close;
        # Tín hiệu mặc định giết tiến trình con, kể cả khi đang kẹt trong một biểu thức chạy quá lâu.
        $SIG{TERM} = $SIG{INT} = 'DEFAULT'; POSIX::sigaction( POSIX::SIGALRM(), POSIX::SigAction->new('DEFAULT') ); alarm TIMEOUT;
        eval { serve($client); 1 } or do { my $error = $@; print STDERR "Lỗi khi dò: $error"; eval { answer( $client, 500, { message => 'Không dò được tệp' } ) }; };
        $client->close; POSIX::_exit(0);
    }
    $running++; $client->close;
}
