namespace Winii;

/// <summary>Finds the speed of music and where its beats fall, from sound alone. Feed it mono samples at 44,100 a second.</summary>
public sealed class BeatFinder
{
    const int Window = 1024, Hop = 441, Rate = 100, Keep = 900; // the music is looked at 100 times a second, over the last 9 seconds
    const double Slowest = 55, Fastest = 200, Step = .25; static readonly int Speeds = (int)((Fastest - Slowest) / Step) + 1;
    readonly float[] _tail = new float[Window]; int _have, _toHop = Hop; readonly double[] _hann = Enumerable.Range(0, Window).Select(i => .5 - .5 * Math.Cos(2 * Math.PI * i / (Window - 1))).ToArray();
    readonly double[] _re = new double[Window], _im = new double[Window]; readonly (int From, int To, double Weight)[] _bands; readonly double[] _last; double _loud = 1e-6;
    readonly List<double> _hits = new(); readonly double[] _votes = new double[Speeds]; int _sinceVote;
    public double? Bpm { get; private set; } /// <summary>Seconds from the latest beat to the newest sample.</summary>
    public double Ago { get; private set; }

    public BeatFinder()
    {
        // Bands get wider as they go up, like hearing does. Drums sit low, so low bands count for more
        var edges = new[] { 1, 2, 3, 4, 5, 7, 9, 12, 16, 21, 28, 37, 49, 65, 86, 114, 151, 200, 265, 350 };
        _bands = edges.Zip(edges.Skip(1), (a, b) => (a, b, a < 5 ? 2.2 : a < 40 ? 1 : .7)).ToArray(); _last = new double[_bands.Length];
    }

    public void Reset() { _hits.Clear(); Array.Clear(_votes); Array.Clear(_last); Bpm = null; _have = 0; _toHop = Hop; _sinceVote = 0; _loud = 1e-6; }

    /// <summary>Returns true when there is a fresh answer, about twice a second.</summary>
    public bool Add(ReadOnlySpan<float> sound)
    {
        var fresh = false;
        foreach (var x in sound)
        {
            _tail[_have % Window] = x; _have++;
            if (--_toHop > 0 || _have < Window) continue; _toHop = Hop; Look();
            if (++_sinceVote >= Rate / 2 && _hits.Count >= 350) { _sinceVote = 0; Decide(); fresh = Bpm != null; }
        }
        return fresh;
    }

    void Look()
    {
        for (var i = 0; i < Window; i++) { _re[i] = _tail[(_have + i) % Window] * _hann[i]; _im[i] = 0; }
        Fft(_re, _im); double hit = 0, most = 0;
        for (var b = 0; b < _bands.Length; b++)
        {
            var (from, to, weight) = _bands[b]; double sum = 0; for (var i = from; i < to; i++) sum += Math.Sqrt(_re[i] * _re[i] + _im[i] * _im[i]); sum /= to - from; most = Math.Max(most, sum);
            var now = Math.Log(1 + 200 * sum / _loud); if (_hits.Count > 0) hit += weight * Math.Max(0, now - _last[b]); _last[b] = now;
        }
        _loud = Math.Max(1e-6, Math.Max(most, _loud * .9985)); // follows the volume, so quiet songs work as well as loud ones
        _hits.Add(hit); if (_hits.Count > Keep) _hits.RemoveAt(0);
    }

    void Decide()
    {
        // Only what stands out from its surroundings counts as a hit
        var n = _hits.Count; var run = new double[n + 1]; for (var i = 0; i < n; i++) run[i + 1] = run[i] + _hits[i];
        var e = new double[n]; for (var i = 0; i < n; i++) { int a = Math.Max(0, i - 25), b = Math.Min(n, i + 26); e[i] = Math.Max(0, _hits[i] - 1.1 * (run[b] - run[a]) / (b - a)); }
        var s = new double[n]; for (var i = 0; i < n; i++) s[i] = .25 * e[Math.Max(0, i - 1)] + .5 * e[i] + .25 * e[Math.Min(n - 1, i + 1)];
        var mean = s.Average(); var far = Math.Min(n - 60, (int)(4 * 60 * Rate / Slowest) + 2); var alike = new double[far + 1];
        for (var lag = 0; lag <= far; lag++) { double sum = 0; for (var i = lag; i < n; i++) sum += (s[i] - mean) * (s[i - lag] - mean); alike[lag] = sum / (n - lag); }
        if (alike[0] <= 1e-9) return; double At(double lag) { var i = (int)lag; return i + 1 > far ? 0 : (alike[i] + (alike[i + 1] - alike[i]) * (lag - i)) / alike[0]; }
        double top = 0; var score = new double[Speeds];
        for (var k = 0; k < Speeds; k++)
        {
            var bpm = Slowest + k * Step; var lag = 60.0 * Rate / bpm; double sum = 0, of = 0; for (var m = 1; m <= 4; m++) if (lag * m < far) { sum += At(lag * m) / m; of += 1.0 / m; }
            var usual = Math.Log2(bpm / 124) / .75; score[k] = Math.Max(0, sum / of) * Math.Exp(-.5 * usual * usual); top = Math.Max(top, score[k]); // most music is near 120, so that settles double or half
        }
        if (top < .03) { for (var k = 0; k < Speeds; k++) _votes[k] *= .9; if (_votes.Max() < .1) Bpm = null; return; } // no clear beat
        for (var k = 0; k < Speeds; k++) _votes[k] = _votes[k] * .82 + score[k] / top * .18;
        var best = Array.IndexOf(_votes, _votes.Max()); double shift = 0;
        if (best > 0 && best < Speeds - 1) { double a = _votes[best - 1], b = _votes[best], c = _votes[best + 1], d = a - 2 * b + c; if (Math.Abs(d) > 1e-12) shift = .5 * (a - c) / d; }
        Bpm = Slowest + (best + shift) * Step; if (Bpm < 95 && n < 550) { Bpm = null; return; } // slow beats need a longer listen to be sure
        var beat = 60.0 * Rate / Bpm.Value; double most = -1; var place = 0.0;
        for (var p = 0.0; p < beat; p += .5) { double sum = 0, w = 1; for (var at = n - 1 - p; at >= 1; at -= beat, w *= .9) { var i = (int)at; sum += w * (s[i] + (s[Math.Min(n - 1, i + 1)] - s[i]) * (at - i)); } if (sum > most) (most, place) = (sum, p); }
        Ago = place / Rate + (Window / 2.0) / 44100;
    }

    static void Fft(double[] re, double[] im)
    {
        var n = re.Length; for (int i = 1, j = 0; i < n; i++) { var bit = n >> 1; for (; (j & bit) != 0; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { (re[i], re[j]) = (re[j], re[i]); (im[i], im[j]) = (im[j], im[i]); } }
        for (var len = 2; len <= n; len <<= 1)
        {
            double ang = -2 * Math.PI / len, cr = Math.Cos(ang), ci = Math.Sin(ang);
            for (var i = 0; i < n; i += len) { double wr = 1, wi = 0; for (var k = 0; k < len / 2; k++) { int a = i + k, b = a + len / 2; double xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; (wr, wi) = (wr * cr - wi * ci, wr * ci + wi * cr); } }
        }
    }
}
