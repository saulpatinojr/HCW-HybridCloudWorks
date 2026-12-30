import React from 'react';
import {
  Chart as ChartJS,
  RadialLinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  Legend,
} from 'chart.js';
import { Radar } from 'react-chartjs-2';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

ChartJS.register(RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend);

/**
 * Framework Radar Chart
 * Visualizes the 5-6 pillars of a framework (e.g., Well-Architected)
 * Data format: { labels: ['Security', 'Cost', ...], datasets: [{ label: 'Score', data: [5, 4, ...] }] }
 */
// `max` is the scale ceiling: 5 for the maturity model, 100 for a stored
// Well-Architected assessment (components/architecture/WafAssessment.jsx).
export default function FrameworkRadar({ data, title = 'Framework Maturity Model', max = 5 }) {
  // No scores, no chart. There is no made-up set to fall back on: a chart of
  // numbers nobody entered would read as a real assessment.
  if (!data) return null;
  const chartData = data;

  const options = {
    scales: {
      r: {
        angleLines: {
          display: true,
          color: 'rgba(128, 128, 128, 0.2)',
        },
        grid: {
          color: 'rgba(128, 128, 128, 0.2)',
        },
        suggestedMin: 0,
        suggestedMax: max,
        ticks: {
          stepSize: max / 5,
          backdropColor: 'transparent',
          display: false, // Hide numbers for cleaner look
        },
        pointLabels: {
          font: {
            size: 11,
            family: 'Inter, sans-serif',
          },
          color: 'rgba(156, 163, 175, 1)', // Tailwind gray-400
        },
      },
    },
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        backgroundColor: 'rgba(17, 24, 39, 0.9)',
        titleColor: '#fff',
        bodyColor: '#cbd5e1',
        padding: 12,
        cornerRadius: 8,
        displayColors: false,
      },
    },
    maintainAspectRatio: false,
  };

  return (
    <Card className="h-full">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-semibold flex items-center justify-between">
          {title}
          <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded">
            Interactive
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="h-[300px] relative">
        <Radar data={chartData} options={options} />
      </CardContent>
    </Card>
  );
}
